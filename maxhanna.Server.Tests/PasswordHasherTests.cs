using System.Security.Cryptography;
using System.Text;
using maxhanna.Server.Services;
using Xunit;

namespace maxhanna.Server.Tests;

public class PasswordHasherTests
{
    [Fact]
    public void Hash_RoundTripsWithPbkdf2()
    {
        string hash = PasswordHasher.Hash("correct horse battery staple", "salt-value");

        Assert.StartsWith("pbkdf2_sha256$", hash);
        Assert.True(PasswordHasher.Verify("correct horse battery staple", hash, "salt-value", out bool needsRehash));
        Assert.False(needsRehash);
        Assert.False(PasswordHasher.Verify("wrong password", hash, "salt-value", out _));
    }

    [Fact]
    public void Hash_UsesDifferentOutputsForDifferentSalts()
    {
        string first = PasswordHasher.Hash("password", "salt-a");
        string second = PasswordHasher.Hash("password", "salt-b");

        Assert.NotEqual(first, second);
    }

    [Fact]
    public void Verify_AcceptsLegacySha256AndRequestsRehash()
    {
        const string password = "legacy-password";
        const string salt = "legacy-salt";
        using var sha256 = SHA256.Create();
        string legacyHash = Convert.ToBase64String(
            sha256.ComputeHash(Encoding.UTF8.GetBytes(password + salt)));

        bool valid = PasswordHasher.Verify(password, legacyHash, salt, out bool needsRehash);

        Assert.True(valid);
        Assert.True(needsRehash);
        Assert.False(PasswordHasher.Verify("wrong", legacyHash, salt, out _));
    }

    [Theory]
    [InlineData("")]
    [InlineData("not-a-hash")]
    [InlineData("pbkdf2_sha256$0$c2FsdA==$aGFzaA==")]
    [InlineData("pbkdf2_sha256$notanint$c2FsdA==$aGFzaA==")]
    [InlineData("pbkdf2_sha256$1000$not-base64$not-base64")]
    public void Verify_RejectsMalformedStoredHashes(string storedHash)
    {
        Assert.False(PasswordHasher.Verify("password", storedHash, "salt", out _));
    }
}
