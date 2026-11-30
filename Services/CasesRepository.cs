using Microsoft.Data.Sqlite;
using System.Text.Json;

namespace Proyecto_Agua_para_la_Finca.Services;

public sealed class CasesRepository(string connectionString)
{
    public async Task InitializeAsync()
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT NOT NULL PRIMARY KEY,
                username TEXT NOT NULL COLLATE NOCASE UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS cases (
                id TEXT NOT NULL PRIMARY KEY,
                owner_user_id TEXT NOT NULL REFERENCES users(id),
                name TEXT NOT NULL COLLATE NOCASE,
                date_label TEXT NOT NULL,
                params_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE (owner_user_id, name)
            );
            """;
        await command.ExecuteNonQueryAsync();
    }

    public async Task MigrateLegacyCasesAsync(string adminUserId)
    {
        await using var connection = await OpenConnectionAsync();
        var columns = await GetCaseColumnsAsync(connection);
        if (!columns.Contains("owner_user_id", StringComparer.OrdinalIgnoreCase))
        {
            await using (var pragma = connection.CreateCommand())
            {
                pragma.CommandText = "PRAGMA foreign_keys = OFF;";
                await pragma.ExecuteNonQueryAsync();
            }

            using var transaction = connection.BeginTransaction();
            await using var migrate = connection.CreateCommand();
            migrate.Transaction = transaction;
            migrate.CommandText = """
                CREATE TABLE cases_with_owner (
                    id TEXT NOT NULL PRIMARY KEY,
                    owner_user_id TEXT NOT NULL REFERENCES users(id),
                    name TEXT NOT NULL COLLATE NOCASE,
                    date_label TEXT NOT NULL,
                    params_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE (owner_user_id, name)
                );

                INSERT INTO cases_with_owner (id, owner_user_id, name, date_label, params_json, created_at, updated_at)
                SELECT id, $adminId, name, date_label, params_json, created_at, updated_at
                FROM cases;

                DROP TABLE cases;
                ALTER TABLE cases_with_owner RENAME TO cases;
                """;
            migrate.Parameters.AddWithValue("$adminId", adminUserId);
            await migrate.ExecuteNonQueryAsync();
            transaction.Commit();

            await using var enableForeignKeys = connection.CreateCommand();
            enableForeignKeys.CommandText = "PRAGMA foreign_keys = ON;";
            await enableForeignKeys.ExecuteNonQueryAsync();
        }

        await using var schema = connection.CreateCommand();
        schema.CommandText = """
            CREATE INDEX IF NOT EXISTS ix_cases_owner_updated_at
                ON cases (owner_user_id, updated_at DESC);
            CREATE TABLE IF NOT EXISTS case_shares (
                case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                shared_by_user_id TEXT NOT NULL REFERENCES users(id),
                created_at TEXT NOT NULL,
                PRIMARY KEY (case_id, user_id)
            );
            CREATE INDEX IF NOT EXISTS ix_case_shares_user_id ON case_shares (user_id);
            """;
        await schema.ExecuteNonQueryAsync();
    }

    public async Task<bool> EnsureUserAsync(string username, string passwordHash, string role)
    {
        var now = DateTimeOffset.UtcNow.ToString("O");
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO users (id, username, password_hash, role, is_active, created_at)
            VALUES ($id, $username, $passwordHash, $role, 1, $createdAt)
            ON CONFLICT(username) DO NOTHING;
            """;
        command.Parameters.AddWithValue("$id", Guid.NewGuid().ToString("N"));
        command.Parameters.AddWithValue("$username", username);
        command.Parameters.AddWithValue("$passwordHash", passwordHash);
        command.Parameters.AddWithValue("$role", role);
        command.Parameters.AddWithValue("$createdAt", now);
        return await command.ExecuteNonQueryAsync() == 1;
    }

    public async Task<UserLogin?> GetUserForLoginAsync(string username)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, username, password_hash, role, is_active, created_at
            FROM users
            WHERE username = $username COLLATE NOCASE;
            """;
        command.Parameters.AddWithValue("$username", username);
        await using var reader = await command.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadUserLogin(reader) : null;
    }

    public async Task<UserProfile?> GetUserByIdAsync(string id)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, username, role, is_active, created_at
            FROM users
            WHERE id = $id;
            """;
        command.Parameters.AddWithValue("$id", id);
        await using var reader = await command.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadUserProfile(reader) : null;
    }

    public async Task<UserProfile?> GetActiveAdminAsync()
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, username, role, is_active, created_at
            FROM users
            WHERE role = 'admin' AND is_active = 1
            ORDER BY created_at, username
            LIMIT 1;
            """;
        await using var reader = await command.ExecuteReaderAsync();
        return await reader.ReadAsync() ? ReadUserProfile(reader) : null;
    }

    public async Task<IReadOnlyList<UserProfile>> GetUsersAsync()
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, username, role, is_active, created_at
            FROM users
            ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, username COLLATE NOCASE;
            """;
        await using var reader = await command.ExecuteReaderAsync();
        var users = new List<UserProfile>();
        while (await reader.ReadAsync())
        {
            users.Add(ReadUserProfile(reader));
        }

        return users;
    }

    public async Task<IReadOnlyList<UserProfile>> GetShareRecipientsAsync()
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, username, role, is_active, created_at
            FROM users
            WHERE role = 'user' AND is_active = 1
            ORDER BY username COLLATE NOCASE;
            """;
        await using var reader = await command.ExecuteReaderAsync();
        var users = new List<UserProfile>();
        while (await reader.ReadAsync())
        {
            users.Add(ReadUserProfile(reader));
        }

        return users;
    }

    public async Task<bool> SetPasswordAsync(string id, string passwordHash)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE users
            SET password_hash = $passwordHash
            WHERE id = $id AND role = 'user';
            """;
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$passwordHash", passwordHash);
        return await command.ExecuteNonQueryAsync() == 1;
    }

    public async Task<bool> SetUserActiveAsync(string id, bool isActive)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE users
            SET is_active = $isActive
            WHERE id = $id AND role = 'user';
            """;
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$isActive", isActive ? 1 : 0);
        return await command.ExecuteNonQueryAsync() == 1;
    }

    public async Task<IReadOnlyList<SavedCase>> GetCasesForUserAsync(string userId, bool isAdmin)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT c.id, c.name, c.date_label, c.params_json, c.owner_user_id, owner.username,
                   CASE WHEN c.owner_user_id = $userId THEN 1 ELSE 0 END,
                   CASE WHEN c.owner_user_id = $userId THEN 'owner' ELSE 'shared' END
            FROM cases c
            JOIN users owner ON owner.id = c.owner_user_id
            WHERE $isAdmin = 1
               OR c.owner_user_id = $userId
               OR EXISTS (
                    SELECT 1 FROM case_shares share
                    WHERE share.case_id = c.id AND share.user_id = $userId
               )
            ORDER BY c.updated_at DESC, c.name COLLATE NOCASE;
            """;
        command.Parameters.AddWithValue("$userId", userId);
        command.Parameters.AddWithValue("$isAdmin", isAdmin ? 1 : 0);

        var cases = new List<SavedCase>();
        await using (var reader = await command.ExecuteReaderAsync())
        {
            while (await reader.ReadAsync())
            {
                var isOwner = reader.GetInt32(6) == 1;
                cases.Add(new SavedCase(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    ParseParameters(reader.GetString(3)),
                    reader.GetString(4),
                    reader.GetString(5),
                    isOwner ? "owner" : isAdmin ? "admin" : "shared",
                    isOwner || isAdmin,
                    []));
            }
        }

        for (var index = 0; index < cases.Count; index++)
        {
            var item = cases[index];
            if (!item.CanManage) continue;
            cases[index] = item with { SharedWith = await GetSharesForCaseAsync(connection, item.Id) };
        }

        return cases;
    }

    public async Task<SavedCase> SaveAsync(string ownerUserId, string name, string dateLabel, JsonElement parameters)
    {
        var now = DateTimeOffset.UtcNow.ToString("O");
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO cases (id, owner_user_id, name, date_label, params_json, created_at, updated_at)
            VALUES ($id, $ownerId, $name, $date, $params, $now, $now)
            ON CONFLICT(owner_user_id, name) DO UPDATE SET
                date_label = excluded.date_label,
                params_json = excluded.params_json,
                updated_at = excluded.updated_at;
            """;
        command.Parameters.AddWithValue("$id", Guid.NewGuid().ToString("N"));
        command.Parameters.AddWithValue("$ownerId", ownerUserId);
        command.Parameters.AddWithValue("$name", name);
        command.Parameters.AddWithValue("$date", dateLabel);
        command.Parameters.AddWithValue("$params", parameters.GetRawText());
        command.Parameters.AddWithValue("$now", now);
        await command.ExecuteNonQueryAsync();
        return await GetOwnedCaseByNameAsync(connection, ownerUserId, name)
            ?? throw new InvalidOperationException("The saved case could not be read back.");
    }

    public async Task<CaseOperation<SavedCase>> UpdateAsync(
        string id,
        string userId,
        bool isAdmin,
        string name,
        string dateLabel,
        JsonElement parameters)
    {
        var access = await GetCasePermissionAsync(id, userId, isAdmin);
        if (access.Status != CaseOperationStatus.Success)
        {
            return new CaseOperation<SavedCase>(access.Status, null);
        }

        await using var connection = await OpenConnectionAsync();
        await using (var duplicateCheck = connection.CreateCommand())
        {
            duplicateCheck.CommandText = """
                SELECT 1 FROM cases
                WHERE owner_user_id = $ownerId AND name = $name AND id <> $id
                LIMIT 1;
                """;
            duplicateCheck.Parameters.AddWithValue("$ownerId", access.Value!);
            duplicateCheck.Parameters.AddWithValue("$name", name);
            duplicateCheck.Parameters.AddWithValue("$id", id);
            if (await duplicateCheck.ExecuteScalarAsync() is not null)
            {
                return new CaseOperation<SavedCase>(CaseOperationStatus.Conflict, null);
            }
        }

        var now = DateTimeOffset.UtcNow.ToString("O");
        await using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE cases
            SET name = $name, date_label = $date, params_json = $params, updated_at = $now
            WHERE id = $id;
            """;
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$name", name);
        command.Parameters.AddWithValue("$date", dateLabel);
        command.Parameters.AddWithValue("$params", parameters.GetRawText());
        command.Parameters.AddWithValue("$now", now);
        await command.ExecuteNonQueryAsync();
        var savedCase = await GetCaseByIdAsync(connection, id);
        return new CaseOperation<SavedCase>(CaseOperationStatus.Success, savedCase);
    }

    public async Task<CaseOperation<bool>> DeleteAsync(string id, string userId, bool isAdmin)
    {
        var access = await GetCasePermissionAsync(id, userId, isAdmin);
        if (access.Status != CaseOperationStatus.Success)
        {
            return new CaseOperation<bool>(access.Status, false);
        }

        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM cases WHERE id = $id;";
        command.Parameters.AddWithValue("$id", id);
        var deleted = await command.ExecuteNonQueryAsync() == 1;
        return new CaseOperation<bool>(deleted ? CaseOperationStatus.Success : CaseOperationStatus.NotFound, deleted);
    }

    public async Task<CaseOperation<bool>> ShareAsync(
        string caseId,
        string userId,
        bool isAdmin,
        string recipientUserId,
        string actingUserId)
    {
        var access = await GetCasePermissionAsync(caseId, userId, isAdmin);
        if (access.Status != CaseOperationStatus.Success)
        {
            return new CaseOperation<bool>(access.Status, false);
        }

        if (string.Equals(access.Value, recipientUserId, StringComparison.Ordinal))
        {
            return new CaseOperation<bool>(CaseOperationStatus.Invalid, false);
        }

        var recipient = await GetUserByIdAsync(recipientUserId);
        if (recipient is null || !recipient.IsActive || recipient.Role != "user")
        {
            return new CaseOperation<bool>(CaseOperationStatus.Invalid, false);
        }

        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO case_shares (case_id, user_id, shared_by_user_id, created_at)
            VALUES ($caseId, $recipientId, $sharedBy, $createdAt)
            ON CONFLICT(case_id, user_id) DO NOTHING;
            """;
        command.Parameters.AddWithValue("$caseId", caseId);
        command.Parameters.AddWithValue("$recipientId", recipientUserId);
        command.Parameters.AddWithValue("$sharedBy", actingUserId);
        command.Parameters.AddWithValue("$createdAt", DateTimeOffset.UtcNow.ToString("O"));
        await command.ExecuteNonQueryAsync();
        return new CaseOperation<bool>(CaseOperationStatus.Success, true);
    }

    public async Task<CaseOperation<bool>> RevokeShareAsync(
        string caseId,
        string userId,
        bool isAdmin,
        string recipientUserId)
    {
        var access = await GetCasePermissionAsync(caseId, userId, isAdmin);
        if (access.Status != CaseOperationStatus.Success)
        {
            return new CaseOperation<bool>(access.Status, false);
        }

        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM case_shares WHERE case_id = $caseId AND user_id = $recipientId;";
        command.Parameters.AddWithValue("$caseId", caseId);
        command.Parameters.AddWithValue("$recipientId", recipientUserId);
        var deleted = await command.ExecuteNonQueryAsync() == 1;
        return new CaseOperation<bool>(
            deleted ? CaseOperationStatus.Success : CaseOperationStatus.NotFound,
            deleted);
    }

    private async Task<CaseOperation<string>> GetCasePermissionAsync(string id, string userId, bool isAdmin)
    {
        await using var connection = await OpenConnectionAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT owner_user_id FROM cases WHERE id = $id;";
        command.Parameters.AddWithValue("$id", id);
        var ownerId = await command.ExecuteScalarAsync() as string;
        if (ownerId is null)
        {
            return new CaseOperation<string>(CaseOperationStatus.NotFound, null);
        }

        return isAdmin || string.Equals(ownerId, userId, StringComparison.Ordinal)
            ? new CaseOperation<string>(CaseOperationStatus.Success, ownerId)
            : new CaseOperation<string>(CaseOperationStatus.Forbidden, ownerId);
    }

    private async Task<IReadOnlyList<SharedUser>> GetSharesForCaseAsync(SqliteConnection connection, string caseId)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT users.id, users.username
            FROM case_shares shares
            JOIN users ON users.id = shares.user_id
            WHERE shares.case_id = $caseId
            ORDER BY users.username COLLATE NOCASE;
            """;
        command.Parameters.AddWithValue("$caseId", caseId);
        await using var reader = await command.ExecuteReaderAsync();
        var shares = new List<SharedUser>();
        while (await reader.ReadAsync())
        {
            shares.Add(new SharedUser(reader.GetString(0), reader.GetString(1)));
        }

        return shares;
    }

    private async Task<SavedCase?> GetOwnedCaseByNameAsync(SqliteConnection connection, string ownerUserId, string name)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT c.id, c.name, c.date_label, c.params_json, c.owner_user_id, users.username
            FROM cases c JOIN users ON users.id = c.owner_user_id
            WHERE c.owner_user_id = $ownerId AND c.name = $name;
            """;
        command.Parameters.AddWithValue("$ownerId", ownerUserId);
        command.Parameters.AddWithValue("$name", name);
        SavedCase savedCase;
        await using (var reader = await command.ExecuteReaderAsync())
        {
            if (!await reader.ReadAsync()) return null;
            savedCase = new SavedCase(
                reader.GetString(0),
                reader.GetString(1),
                reader.GetString(2),
                ParseParameters(reader.GetString(3)),
                reader.GetString(4),
                reader.GetString(5),
                "owner",
                true,
                []);
        }

        return savedCase with { SharedWith = await GetSharesForCaseAsync(connection, savedCase.Id) };
    }

    private async Task<SavedCase?> GetCaseByIdAsync(SqliteConnection connection, string id)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT c.id, c.name, c.date_label, c.params_json, c.owner_user_id, users.username
            FROM cases c JOIN users ON users.id = c.owner_user_id
            WHERE c.id = $id;
            """;
        command.Parameters.AddWithValue("$id", id);
        SavedCase savedCase;
        await using (var reader = await command.ExecuteReaderAsync())
        {
            if (!await reader.ReadAsync()) return null;
            savedCase = new SavedCase(
                reader.GetString(0),
                reader.GetString(1),
                reader.GetString(2),
                ParseParameters(reader.GetString(3)),
                reader.GetString(4),
                reader.GetString(5),
                "owner",
                true,
                []);
        }

        return savedCase with { SharedWith = await GetSharesForCaseAsync(connection, savedCase.Id) };
    }

    private static async Task<HashSet<string>> GetCaseColumnsAsync(SqliteConnection connection)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = "PRAGMA table_info(cases);";
        await using var reader = await command.ExecuteReaderAsync();
        var columns = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (await reader.ReadAsync())
        {
            columns.Add(reader.GetString(1));
        }

        return columns;
    }

    private async Task<SqliteConnection> OpenConnectionAsync()
    {
        var connection = new SqliteConnection(connectionString);
        await connection.OpenAsync();
        return connection;
    }

    private static JsonElement ParseParameters(string json)
    {
        using var document = JsonDocument.Parse(json);
        return document.RootElement.Clone();
    }

    private static UserLogin ReadUserLogin(SqliteDataReader reader) =>
        new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetInt32(4) == 1, reader.GetString(5));

    private static UserProfile ReadUserProfile(SqliteDataReader reader) =>
        new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetInt32(3) == 1, reader.GetString(4));
}

public sealed record SavedCase(
    string Id,
    string Nombre,
    string Fecha,
    JsonElement Params,
    string OwnerId,
    string Owner,
    string Access,
    bool CanManage,
    IReadOnlyList<SharedUser> SharedWith);

public sealed record SharedUser(string UserId, string Username);

public sealed record SaveCaseRequest(string? Id, string? Nombre, string? Fecha, JsonElement Params);

public sealed record LoginRequest(string? Usuario, string? Contrasena);

public sealed record UserLogin(string Id, string Username, string PasswordHash, string Role, bool IsActive, string CreatedAt);

public sealed record UserProfile(string Id, string Username, string Role, bool IsActive, string CreatedAt);

public sealed record CreateUserRequest(string? Username, string? Password);

public sealed record UserPasswordRequest(string? Password);

public sealed record UserStatusRequest(bool IsActive);

public sealed record ShareCaseRequest(string? UserId);

public enum CaseOperationStatus
{
    Success,
    NotFound,
    Forbidden,
    Conflict,
    Invalid
}

public sealed record CaseOperation<T>(CaseOperationStatus Status, T? Value);
