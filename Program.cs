using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Data.Sqlite;
using Npgsql;
using Proyecto_Agua_para_la_Finca.Services;
using System.Security.Claims;

var builder = WebApplication.CreateBuilder(args);

var configuredProvider = builder.Configuration["Storage:Provider"];
var explicitlyUsesPostgres = string.Equals(configuredProvider, "PostgreSQL", StringComparison.OrdinalIgnoreCase);
var configuredPostgresConnectionString = builder.Configuration.GetConnectionString("Postgres");
var localNeonConnectionString = builder.Environment.IsDevelopment()
    && string.IsNullOrWhiteSpace(configuredPostgresConnectionString)
    && (string.IsNullOrWhiteSpace(configuredProvider) || explicitlyUsesPostgres)
    ? TryGetLocalNeonConnectionString(builder.Environment.ContentRootPath)
    : null;
var usePostgres = explicitlyUsesPostgres
    || (string.IsNullOrWhiteSpace(configuredProvider) && localNeonConnectionString is not null);
if (builder.Environment.IsProduction() && !usePostgres)
{
    throw new InvalidOperationException(
        "Production requires Storage__Provider=PostgreSQL and ConnectionStrings__Postgres. Configure both in the hosting provider; SQLite is development-only.");
}

string connectionString;
if (usePostgres)
{
    var postgresConnectionString = string.IsNullOrWhiteSpace(configuredPostgresConnectionString)
        ? localNeonConnectionString
        : configuredPostgresConnectionString;
    if (string.IsNullOrWhiteSpace(postgresConnectionString))
    {
        throw new InvalidOperationException(
            "PostgreSQL was selected, but ConnectionStrings__Postgres is missing. Add the external PostgreSQL connection string as a secret environment variable.");
    }

    connectionString = postgresConnectionString;
}
else
{
    var configuredDatabasePath = builder.Configuration["Storage:DatabasePath"] ?? "App_Data/cases.db";
    var databasePath = Path.GetFullPath(Path.IsPathRooted(configuredDatabasePath)
        ? configuredDatabasePath
        : Path.Combine(builder.Environment.ContentRootPath, configuredDatabasePath));
    var webRootPath = Path.GetFullPath(builder.Environment.WebRootPath
        ?? Path.Combine(builder.Environment.ContentRootPath, "wwwroot"));
    var databasePathRelativeToWebRoot = Path.GetRelativePath(webRootPath, databasePath);
    if (databasePathRelativeToWebRoot == "."
        || (!Path.IsPathRooted(databasePathRelativeToWebRoot)
            && databasePathRelativeToWebRoot != ".."
            && !databasePathRelativeToWebRoot.StartsWith($"..{Path.DirectorySeparatorChar}", StringComparison.Ordinal)))
    {
        throw new InvalidOperationException("The cases database must be stored outside the public web root.");
    }

    Directory.CreateDirectory(Path.GetDirectoryName(databasePath)!);
    connectionString = new SqliteConnectionStringBuilder
    {
        DataSource = databasePath,
        Mode = SqliteOpenMode.ReadWriteCreate,
        DefaultTimeout = 5,
        ForeignKeys = true
    }.ToString();
}

var casesRepository = new CasesRepository(connectionString, usePostgres);
await casesRepository.InitializeAsync();
var newlyCreatedDemoAccounts = new List<string>();

var configuredAdminUsername = builder.Configuration["Authentication:Username"]?.Trim();
var configuredAdminPassword = builder.Configuration["Authentication:Password"];
if (builder.Environment.IsDevelopment())
{
    await EnsureBootstrapUserAsync(casesRepository, "admin", "admin", "admin");
    foreach (var username in new[] { "usuario1", "usuario2", "usuario3" })
    {
        if (await EnsureBootstrapUserAsync(casesRepository, username, username, "user"))
        {
            newlyCreatedDemoAccounts.Add(username);
        }
    }
}
else if (!string.IsNullOrWhiteSpace(configuredAdminUsername)
    && !string.IsNullOrEmpty(configuredAdminPassword))
{
    await EnsureBootstrapUserAsync(casesRepository, configuredAdminUsername, configuredAdminPassword, "admin");
}
else if (!string.IsNullOrWhiteSpace(configuredAdminUsername) || !string.IsNullOrEmpty(configuredAdminPassword))
{
    throw new InvalidOperationException("Configure both Authentication:Username and Authentication:Password to bootstrap the production admin.");
}

var migrationAdmin = await casesRepository.GetActiveAdminAsync()
    ?? throw new InvalidOperationException(
        "No active admin exists. Set Authentication__Username and Authentication__Password in the Production environment to bootstrap one.");
await casesRepository.MigrateLegacyCasesAsync(migrationAdmin.Id);
foreach (var username in newlyCreatedDemoAccounts)
{
    var demoUser = await casesRepository.GetUserForLoginAsync(username);
    if (demoUser is null) continue;

    var demoCase = username switch
    {
        "usuario1" => (
            "Parcela de demostración",
            """{"nombreFinca":"Parcela de demostración","areaTecho":"120","capacidadTanque":"20","material":"0.90","checkAnimales":false,"checkCultivo":true,"tipoCultivo":"maiz","areaCultivo":"1500","sistemaRiego":"0.85"}"""),
        "usuario2" => (
            "Finca ganadera de demostración",
            """{"nombreFinca":"Finca ganadera de demostración","areaTecho":"180","capacidadTanque":"30","material":"0.85","checkAnimales":true,"tipoGanado":"bovino_carne","cabezasBovinos":"12","checkCultivo":false,"tipoCultivo":"pasto","areaCultivo":"1000","sistemaRiego":"0.85"}"""),
        _ => (
            "Finca mixta de demostración",
            """{"nombreFinca":"Finca mixta de demostración","areaTecho":"90","capacidadTanque":"12","material":"0.92","checkAnimales":true,"tipoGanado":"bovino_leche","cabezasBovinos":"4","checkCultivo":true,"tipoCultivo":"melon","areaCultivo":"800","sistemaRiego":"0.90"}""")
    };
    using var demoDocument = System.Text.Json.JsonDocument.Parse(demoCase.Item2);
    await casesRepository.SaveAsync(
        demoUser.Id,
        $"{username} · {demoCase.Item1}",
        DateTime.UtcNow.ToString("yyyy-MM-dd"),
        demoDocument.RootElement);
}
builder.Services.AddSingleton(casesRepository);

builder.Services
    .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "CosechaLluvia.Auth";
        options.Cookie.HttpOnly = true;
        options.Cookie.IsEssential = true;
        options.Cookie.SameSite = SameSiteMode.Strict;
        options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
            ? CookieSecurePolicy.SameAsRequest
            : CookieSecurePolicy.Always;
        options.ExpireTimeSpan = TimeSpan.FromHours(8);
        options.SlidingExpiration = true;
        options.Events.OnValidatePrincipal = async context =>
        {
            var principal = context.Principal;
            var userId = principal?.FindFirstValue(ClaimTypes.NameIdentifier);
            var user = userId is null ? null : await casesRepository.GetUserByIdAsync(userId);
            if (user is null
                || !user.IsActive
                || user.Username != principal?.Identity?.Name
                || user.Role != principal.FindFirstValue(ClaimTypes.Role))
            {
                context.RejectPrincipal();
                await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            }
        };
        options.Events.OnRedirectToLogin = context =>
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
        options.Events.OnRedirectToAccessDenied = context =>
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };
    });
builder.Services.AddAuthorization();

var app = builder.Build();

app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/api/auth/session", (ClaimsPrincipal user) =>
{
    if (user.Identity?.IsAuthenticated != true)
    {
        return Results.Ok(new { authenticated = false, username = (string?)null });
    }

    return Results.Ok(new
    {
        authenticated = true,
        username = user.Identity.Name,
        userId = user.FindFirstValue(ClaimTypes.NameIdentifier),
        role = user.FindFirstValue(ClaimTypes.Role),
        isAdmin = user.IsInRole("admin")
    });
});

app.MapPost("/api/auth/login", async (
    LoginRequest request,
    HttpContext context,
    CasesRepository repository) =>
{
    var username = request.Usuario?.Trim();
    if (string.IsNullOrEmpty(username) || string.IsNullOrEmpty(request.Contrasena))
    {
        PasswordHasher.Verify(request.Contrasena ?? string.Empty, null);
        return Results.Unauthorized();
    }

    var user = await repository.GetUserForLoginAsync(username);
    var passwordMatches = PasswordHasher.Verify(request.Contrasena, user?.PasswordHash);
    if (user is null || !user.IsActive || !passwordMatches)
    {
        return Results.Unauthorized();
    }

    var identity = new ClaimsIdentity(
        [
            new Claim(ClaimTypes.NameIdentifier, user.Id),
            new Claim(ClaimTypes.Name, user.Username),
            new Claim(ClaimTypes.Role, user.Role)
        ],
        CookieAuthenticationDefaults.AuthenticationScheme);
    await context.SignInAsync(
        CookieAuthenticationDefaults.AuthenticationScheme,
        new ClaimsPrincipal(identity),
        new AuthenticationProperties { IsPersistent = false, AllowRefresh = true });

    return Results.Ok(new
    {
        username = user.Username,
        userId = user.Id,
        role = user.Role,
        isAdmin = user.Role == "admin"
    });
});

app.MapPost("/api/auth/logout", async (HttpContext context) =>
{
    await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
    return Results.NoContent();
}).RequireAuthorization();

app.MapGet("/api/cases", async (ClaimsPrincipal user, CasesRepository repository) =>
{
    var userId = user.FindFirstValue(ClaimTypes.NameIdentifier)!;
    return Results.Ok(await repository.GetCasesForUserAsync(userId, user.IsInRole("admin")));
}).RequireAuthorization();

app.MapPost("/api/cases", async (
    SaveCaseRequest request,
    ClaimsPrincipal user,
    CasesRepository repository) =>
{
    var validation = ValidateCaseRequest(request);
    if (validation is not null) return validation;

    if (!string.IsNullOrWhiteSpace(request.Id))
    {
        if (!IsValidRecordId(request.Id))
        {
            return Results.BadRequest(new { message = "El identificador del caso no es válido." });
        }

        var update = await repository.UpdateAsync(
            request.Id,
            user.FindFirstValue(ClaimTypes.NameIdentifier)!,
            user.IsInRole("admin"),
            request.Nombre!.Trim(),
            GetDateLabel(request.Fecha),
            request.Params);
        return update.Status switch
        {
            CaseOperationStatus.Success => Results.Ok(update.Value),
            CaseOperationStatus.Forbidden => Results.Forbid(),
            CaseOperationStatus.NotFound => Results.NotFound(),
            CaseOperationStatus.Conflict => Results.Conflict(new { message = "Ya existe una finca con ese nombre bajo el mismo propietario." }),
            _ => Results.BadRequest()
        };
    }

    var savedCase = await repository.SaveAsync(
        user.FindFirstValue(ClaimTypes.NameIdentifier)!,
        request.Nombre!.Trim(),
        GetDateLabel(request.Fecha),
        request.Params);
    return Results.Ok(savedCase);
}).RequireAuthorization();

app.MapDelete("/api/cases/{id}", async (
    string id,
    ClaimsPrincipal user,
    CasesRepository repository) =>
{
    if (!IsValidRecordId(id))
    {
        return Results.BadRequest(new { message = "El identificador del caso no es válido." });
    }

    var result = await repository.DeleteAsync(
        id,
        user.FindFirstValue(ClaimTypes.NameIdentifier)!,
        user.IsInRole("admin"));
    return result.Status switch
    {
        CaseOperationStatus.Success => Results.NoContent(),
        CaseOperationStatus.Forbidden => Results.Forbid(),
        CaseOperationStatus.NotFound => Results.NotFound(),
        _ => Results.BadRequest()
    };
}).RequireAuthorization();

app.MapGet("/api/share-recipients", async (CasesRepository repository) =>
    Results.Ok(await repository.GetShareRecipientsAsync()))
    .RequireAuthorization();

app.MapPost("/api/cases/{id}/shares", async (
    string id,
    ShareCaseRequest request,
    ClaimsPrincipal user,
    CasesRepository repository) =>
{
    if (!IsValidRecordId(id)
        || !Guid.TryParseExact(request.UserId, "N", out _))
    {
        return Results.BadRequest(new { message = "El caso o usuario seleccionado no es válido." });
    }

    var result = await repository.ShareAsync(
        id,
        user.FindFirstValue(ClaimTypes.NameIdentifier)!,
        user.IsInRole("admin"),
        request.UserId!,
        user.FindFirstValue(ClaimTypes.NameIdentifier)!);
    return result.Status switch
    {
        CaseOperationStatus.Success => Results.NoContent(),
        CaseOperationStatus.Forbidden => Results.Forbid(),
        CaseOperationStatus.NotFound => Results.NotFound(),
        _ => Results.BadRequest(new { message = "Selecciona un usuario activo distinto del propietario." })
    };
}).RequireAuthorization();

app.MapDelete("/api/cases/{id}/shares/{userId}", async (
    string id,
    string userId,
    ClaimsPrincipal user,
    CasesRepository repository) =>
{
    if (!IsValidRecordId(id) || !Guid.TryParseExact(userId, "N", out _))
    {
        return Results.BadRequest(new { message = "El caso o usuario seleccionado no es válido." });
    }

    var result = await repository.RevokeShareAsync(
        id,
        user.FindFirstValue(ClaimTypes.NameIdentifier)!,
        user.IsInRole("admin"),
        userId);
    return result.Status switch
    {
        CaseOperationStatus.Success => Results.NoContent(),
        CaseOperationStatus.Forbidden => Results.Forbid(),
        CaseOperationStatus.NotFound => Results.NotFound(),
        _ => Results.BadRequest()
    };
}).RequireAuthorization();

app.MapGet("/api/users", async (CasesRepository repository) =>
    Results.Ok(await repository.GetUsersAsync()))
    .RequireAuthorization(policy => policy.RequireRole("admin"));

app.MapPost("/api/users", async (CreateUserRequest request, CasesRepository repository) =>
{
    var username = request.Username?.Trim().ToLowerInvariant();
    if (!IsValidUsername(username))
    {
        return Results.BadRequest(new { message = "El usuario debe tener 3–32 caracteres: letras, números, punto, guion o guion bajo." });
    }
    if (string.IsNullOrEmpty(request.Password) || request.Password.Length < 8)
    {
        return Results.BadRequest(new { message = "La contraseña debe tener al menos 8 caracteres." });
    }

    if (!await repository.EnsureUserAsync(username!, PasswordHasher.Hash(request.Password), "user"))
    {
        return Results.Conflict(new { message = "Ya existe una cuenta con ese usuario." });
    }

    var created = await repository.GetUserForLoginAsync(username!);
    return Results.Created($"/api/users/{created!.Id}", new UserProfile(
        created.Id,
        created.Username,
        created.Role,
        created.IsActive,
        created.CreatedAt));
}).RequireAuthorization(policy => policy.RequireRole("admin"));

app.MapPut("/api/users/{id}/password", async (
    string id,
    UserPasswordRequest request,
    CasesRepository repository) =>
{
    if (!Guid.TryParseExact(id, "N", out _))
    {
        return Results.BadRequest(new { message = "El identificador del usuario no es válido." });
    }
    if (string.IsNullOrEmpty(request.Password) || request.Password.Length < 8)
    {
        return Results.BadRequest(new { message = "La contraseña debe tener al menos 8 caracteres." });
    }

    return await repository.SetPasswordAsync(id, PasswordHasher.Hash(request.Password))
        ? Results.NoContent()
        : Results.NotFound();
}).RequireAuthorization(policy => policy.RequireRole("admin"));

app.MapPut("/api/users/{id}/status", async (
    string id,
    UserStatusRequest request,
    CasesRepository repository) =>
{
    if (!Guid.TryParseExact(id, "N", out _))
    {
        return Results.BadRequest(new { message = "El identificador del usuario no es válido." });
    }

    return await repository.SetUserActiveAsync(id, request.IsActive)
        ? Results.NoContent()
        : Results.NotFound();
}).RequireAuthorization(policy => policy.RequireRole("admin"));

app.Run();

static async Task<bool> EnsureBootstrapUserAsync(
    CasesRepository repository,
    string username,
    string password,
    string role)
{
    if (await repository.GetUserForLoginAsync(username) is null)
    {
        return await repository.EnsureUserAsync(username, PasswordHasher.Hash(password), role);
    }

    return false;
}

static IResult? ValidateCaseRequest(SaveCaseRequest request)
{
    var name = request.Nombre?.Trim();
    if (string.IsNullOrWhiteSpace(name) || name.Length > 120)
    {
        return Results.BadRequest(new { message = "El nombre del caso debe tener entre 1 y 120 caracteres." });
    }

    if (request.Params.ValueKind != System.Text.Json.JsonValueKind.Object
        || request.Params.GetRawText().Length > 256_000)
    {
        return Results.BadRequest(new { message = "Los parámetros del caso no tienen un formato válido." });
    }

    if (!string.IsNullOrWhiteSpace(request.Fecha) && request.Fecha.Trim().Length > 32)
    {
        return Results.BadRequest(new { message = "La fecha del caso no tiene un formato válido." });
    }

    return null;
}

static string GetDateLabel(string? date) =>
    string.IsNullOrWhiteSpace(date) ? DateTime.UtcNow.ToString("yyyy-MM-dd") : date.Trim();

static bool IsValidUsername(string? username) =>
    username is { Length: >= 3 and <= 32 }
    && username.All(character => char.IsAsciiLetterOrDigit(character) || character is '.' or '_' or '-');

static bool IsValidRecordId(string? id) =>
    !string.IsNullOrWhiteSpace(id)
    && id.Length <= 128
    && !id.Contains('/')
    && !id.Contains('\\');

static string? TryGetLocalNeonConnectionString(string contentRootPath)
{
    var envPath = Path.Combine(contentRootPath, ".env.local");
    if (!File.Exists(envPath)) return null;

    foreach (var line in File.ReadLines(envPath))
    {
        var entry = line.Trim();
        if (entry.Length == 0 || entry.StartsWith('#')) continue;
        if (entry.StartsWith("export ", StringComparison.Ordinal))
        {
            entry = entry["export ".Length..].TrimStart();
        }

        var separator = entry.IndexOf('=');
        if (separator <= 0
            || !string.Equals(entry[..separator].Trim(), "DATABASE_URL", StringComparison.Ordinal))
        {
            continue;
        }

        var databaseUrl = entry[(separator + 1)..].Trim();
        if (databaseUrl.Length >= 2
            && ((databaseUrl[0] == '"' && databaseUrl[^1] == '"')
                || (databaseUrl[0] == '\'' && databaseUrl[^1] == '\'')))
        {
            databaseUrl = databaseUrl[1..^1];
        }

        return ParseNeonDatabaseUrl(databaseUrl);
    }

    return null;
}

static string ParseNeonDatabaseUrl(string databaseUrl)
{
    if (!Uri.TryCreate(databaseUrl, UriKind.Absolute, out var uri)
        || (uri.Scheme != "postgres" && uri.Scheme != "postgresql"))
    {
        throw new InvalidOperationException("DATABASE_URL in .env.local must be a PostgreSQL URI.");
    }

    var userInfo = uri.GetComponents(UriComponents.UserInfo, UriFormat.UriEscaped);
    var passwordSeparator = userInfo.IndexOf(':');
    var database = Uri.UnescapeDataString(uri.AbsolutePath.Trim('/'));
    if (passwordSeparator <= 0 || string.IsNullOrWhiteSpace(database))
    {
        throw new InvalidOperationException("DATABASE_URL in .env.local must include a username, password, and database.");
    }

    return new NpgsqlConnectionStringBuilder
    {
        Host = uri.Host,
        Port = uri.IsDefaultPort ? 5432 : uri.Port,
        Database = database,
        Username = Uri.UnescapeDataString(userInfo[..passwordSeparator]),
        Password = Uri.UnescapeDataString(userInfo[(passwordSeparator + 1)..]),
        SslMode = SslMode.Require
    }.ConnectionString;
}
