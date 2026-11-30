using System.Security.Cryptography;

namespace Proyecto_Agua_para_la_Finca.Services;

public static class PasswordHasher
{
    private const int Iterations = 310_000;
    private const int SaltLength = 16;
    private const int HashLength = 32;
    private static readonly string DummyHash = Hash("nonexistent-account-password");

    public static string Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltLength);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, HashLength);
        return $"pbkdf2-sha256${Iterations}${Convert.ToBase64String(salt)}${Convert.ToBase64String(hash)}";
    }

    public static bool Verify(string password, string? encodedHash)
    {
        var parts = encodedHash?.Split('$');
        if (parts is not { Length: 4 }
            || parts[0] != "pbkdf2-sha256"
            || !int.TryParse(parts[1], out var iterations)
            || iterations is < 100_000 or > 1_000_000)
        {
            return VerifyHash(password, DummyHash);
        }

        try
        {
            var salt = Convert.FromBase64String(parts[2]);
            var expected = Convert.FromBase64String(parts[3]);
            if (salt.Length != SaltLength || expected.Length != HashLength)
            {
                return VerifyHash(password, DummyHash);
            }

            var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations, HashAlgorithmName.SHA256, HashLength);
            return CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch (FormatException)
        {
            return VerifyHash(password, DummyHash);
        }
    }

    private static bool VerifyHash(string password, string encodedHash)
    {
        var parts = encodedHash.Split('$');
        var salt = Convert.FromBase64String(parts[2]);
        var expected = Convert.FromBase64String(parts[3]);
        var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, int.Parse(parts[1]), HashAlgorithmName.SHA256, HashLength);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }
}
