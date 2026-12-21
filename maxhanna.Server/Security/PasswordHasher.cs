using System.Security.Cryptography;
using System.Text;

namespace maxhanna.Server.Services
{
    /// <summary>
    /// Slow password hashing with PBKDF2-HMAC-SHA256. Legacy single-round
    /// SHA-256 hashes are still accepted so existing users can log in and get
    /// upgraded to the slow format.
    /// </summary>
    public static class PasswordHasher
    {
        public const int DefaultIterations = 210_000;
        private const string Prefix = "pbkdf2_sha256";
        private const int HashSizeBytes = 32;

        public static string Hash(string password, string salt)
        {
            return Hash(password, salt, DefaultIterations);
        }

        public static string Hash(string password, string salt, int iterations)
        {
            if (iterations <= 0) throw new ArgumentOutOfRangeException(nameof(iterations));
            byte[] saltBytes = Encoding.UTF8.GetBytes(salt ?? string.Empty);
            byte[] hash = Rfc2898DeriveBytes.Pbkdf2(
                password ?? string.Empty,
                saltBytes,
                iterations,
                HashAlgorithmName.SHA256,
                HashSizeBytes);
            return $"{Prefix}${iterations}${Convert.ToBase64String(saltBytes)}${Convert.ToBase64String(hash)}";
        }

        public static bool Verify(string password, string storedHash, string salt, out bool needsRehash)
        {
            needsRehash = false;
            if (string.IsNullOrEmpty(storedHash)) return false;

            if (!storedHash.StartsWith(Prefix + "$", StringComparison.Ordinal))
            {
                string legacy = HashLegacySha256(password, salt);
                bool legacyOk = FixedTimeEquals(legacy, storedHash);
                if (legacyOk) needsRehash = true;
                return legacyOk;
            }

            string[] parts = storedHash.Split('$');
            if (parts.Length != 4 ||
                !int.TryParse(parts[1], out int iterations) ||
                iterations <= 0)
            {
                return false;
            }

            byte[] saltBytes;
            byte[] expected;
            try
            {
                saltBytes = Convert.FromBase64String(parts[2]);
                expected = Convert.FromBase64String(parts[3]);
            }
            catch (FormatException)
            {
                return false;
            }

            if (expected.Length == 0) return false;
            byte[] actual = Rfc2898DeriveBytes.Pbkdf2(
                password ?? string.Empty,
                saltBytes,
                iterations,
                HashAlgorithmName.SHA256,
                expected.Length);
            bool ok = CryptographicOperations.FixedTimeEquals(actual, expected);
            if (ok && iterations < DefaultIterations) needsRehash = true;
            return ok;
        }

        private static string HashLegacySha256(string password, string salt)
        {
            using var sha256 = SHA256.Create();
            byte[] bytes = sha256.ComputeHash(Encoding.UTF8.GetBytes((password ?? string.Empty) + (salt ?? string.Empty)));
            return Convert.ToBase64String(bytes);
        }

        private static bool FixedTimeEquals(string left, string right)
        {
            byte[] leftBytes = Encoding.UTF8.GetBytes(left);
            byte[] rightBytes = Encoding.UTF8.GetBytes(right);
            return leftBytes.Length == rightBytes.Length &&
                   CryptographicOperations.FixedTimeEquals(leftBytes, rightBytes);
        }
    }
}
