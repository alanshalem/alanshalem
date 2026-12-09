using System.Text.Json;
using Blog.Application.Audit;

namespace Blog.Tests;

/// <summary>
/// What the audit log and the error table never store (S1, S3): a value under a key that names a secret, at any depth and
/// whatever the key's prefix, in structured details and in free text (connection strings, query strings, JSON, YAML,
/// headers, URLs). The key stays, the value goes.
/// </summary>
public class AuditRedactorTests
{
    private const string Mask = AuditRedactor.Mask;

    [Theory]
    [InlineData("password=hunter2", "password=***")]
    [InlineData("Server=db;User Id=sa;Password=hunter2;Timeout=5", "Server=db;User Id=sa;Password=***;Timeout=5")]
    [InlineData("pwd: hunter2", "pwd: ***")]
    [InlineData("pass=SECRET", "pass=***")]
    [InlineData("login failed pass: SECRET;", "login failed pass: ***;")]
    [InlineData("?token=abc123&page=2", "?token=***&page=2")]
    [InlineData("CAPTCHA_SECRET=abc123", "CAPTCHA_SECRET=***")]
    [InlineData("db_password = hunter2", "db_password = ***")]
    [InlineData("x-api-key: abc123", "x-api-key: ***")]
    [InlineData("newPassword=abc123", "newPassword=***")]
    [InlineData("Builder__Token=abcdef", "Builder__Token=***")]
    [InlineData("{\"password\":\"hunter2\",\"user\":\"ana\"}", "{\"password\":\"***\",\"user\":\"ana\"}")]
    [InlineData("{'secret': 'hunter2'}", "{'secret': '***'}")]
    [InlineData("contraseña: hunter2", "contraseña: ***")]
    [InlineData("passphrase=correct-horse", "passphrase=***")]
    [InlineData("passphrase: hunter2", "passphrase: ***")]
    [InlineData("api key: abc123", "api key: ***")]
    [InlineData("API Key = abc123", "API Key = ***")]
    [InlineData("private key: abc123", "private key: ***")]
    [InlineData("otp=123456", "otp=***")]
    [InlineData("login otp: 123456 failed", "login otp: *** failed")]
    [InlineData("session=abcdef0123", "session=***")]
    [InlineData("{\"session\":\"abc\"}", "{\"session\":\"***\"}")]
    public void A_value_after_a_secret_looking_key_is_masked_and_its_key_stays(string text, string expected) =>
        Assert.Equal(expected, AuditRedactor.RedactText(text));

    [Theory]
    [InlineData("Authorization: Basic dXNlcjpodW50ZXIy", "Authorization: ***")]
    [InlineData("authorization=Bearer abc.def.ghi", "authorization=***")]
    [InlineData("Cookie: __Host-admin=abc; theme=dark", "Cookie: ***")]
    [InlineData("Set-Cookie: session=abc; Path=/; HttpOnly", "Set-Cookie: ***")]
    [InlineData("calling with Bearer abc.def-ghi_jkl== now", "calling with Bearer *** now")]
    [InlineData("postgres://app:hunter2@db:5432/site", "postgres://app:***@db:5432/site")]
    [InlineData("ftp://:S@host", "ftp://:***@host")]
    [InlineData("https://TOKEN@host/", "https://***@host/")]
    public void Headers_bearer_tokens_and_the_password_of_a_url_are_masked(string text, string expected) =>
        Assert.Equal(expected, AuditRedactor.RedactText(text));

    [Theory]
    [InlineData("The builder answered 502 to a rebuild request.")]
    [InlineData("Could not reach http://builder:4000/rebuild")]
    [InlineData("token count is 3")]
    [InlineData("The sweep passed: 3 applications")]
    [InlineData("mail to ana@example.com failed")]
    [InlineData("")]
    public void Text_without_a_secret_is_left_as_it_is(string text) => Assert.Equal(text, AuditRedactor.RedactText(text));

    [Fact]
    public void Text_longer_than_the_limit_is_cut_before_it_is_searched() =>
        Assert.Equal(AuditRedactor.MaxTextLength, AuditRedactor.RedactText(new string('a', 100_000)).Length);

    [Theory]
    [InlineData("password")]
    [InlineData("newPassword")]
    [InlineData("CAPTCHA_SECRET")]
    [InlineData("accessToken")]
    [InlineData("apiKey")]
    [InlineData("api-key")]
    [InlineData("cookie")]
    [InlineData("Authorization")]
    [InlineData("passwordHash")]
    [InlineData("securityStamp")]
    [InlineData("confirmation")]
    public void A_key_that_names_a_secret_is_sensitive(string key) => Assert.True(AuditRedactor.IsSensitiveKey(key));

    [Theory]
    [InlineData("status")]
    [InlineData("slug")]
    [InlineData("visible")]
    [InlineData("count")]
    public void An_ordinary_key_is_not(string key) => Assert.False(AuditRedactor.IsSensitiveKey(key));

    [Fact]
    public void Details_become_json_with_the_sensitive_keys_masked_at_any_depth()
    {
        var json = AuditRedactor.ToRedactedJson(new Dictionary<string, object?>
        {
            ["slug"] = "acme",
            ["visible"] = true,
            ["count"] = 3,
            ["password"] = "hunter2",
            ["nested"] = new Dictionary<string, object?> { ["apiKey"] = "abc", ["fine"] = "yes" },
            ["list"] = new object[] { new Dictionary<string, object?> { ["token"] = "abc" }, "plain" },
            ["plainObject"] = new { name = "ana", secret = "abc", inner = new { cookie = "abc" }, items = new[] { new { hash = "abc", n = 1 } } },
            ["status"] = StatusKind.ChangedByAdmin,
        });

        using var parsed = JsonDocument.Parse(json!);
        var root = parsed.RootElement;
        Assert.Equal("acme", root.GetProperty("slug").GetString());
        Assert.True(root.GetProperty("visible").GetBoolean());
        Assert.Equal(3, root.GetProperty("count").GetInt32());
        Assert.Equal(Mask, root.GetProperty("password").GetString());
        Assert.Equal(Mask, root.GetProperty("nested").GetProperty("apiKey").GetString());
        Assert.Equal("yes", root.GetProperty("nested").GetProperty("fine").GetString());
        Assert.Equal(Mask, root.GetProperty("list")[0].GetProperty("token").GetString());
        Assert.Equal("plain", root.GetProperty("list")[1].GetString());
        var plain = root.GetProperty("plainObject");
        Assert.Equal("ana", plain.GetProperty("name").GetString());
        Assert.Equal(Mask, plain.GetProperty("secret").GetString());
        Assert.Equal(Mask, plain.GetProperty("inner").GetProperty("cookie").GetString());
        Assert.Equal(Mask, plain.GetProperty("items")[0].GetProperty("hash").GetString());
        Assert.Equal(1, plain.GetProperty("items")[0].GetProperty("n").GetInt32());
        Assert.Equal("changedByAdmin", root.GetProperty("status").GetString());
        Assert.DoesNotContain("hunter2", json, StringComparison.Ordinal);
    }

    [Fact]
    public void A_text_detail_is_searched_for_secrets_too()
    {
        var json = AuditRedactor.ToRedactedJson(new Dictionary<string, object?> { ["error"] = "failed: Password=hunter2;Server=db" });

        Assert.DoesNotContain("hunter2", json, StringComparison.Ordinal);
        Assert.Contains("Server=db", json, StringComparison.Ordinal);
    }

    [Fact]
    public void No_details_is_no_json()
    {
        Assert.Null(AuditRedactor.ToRedactedJson(null));
        Assert.Null(AuditRedactor.ToRedactedJson(new Dictionary<string, object?>()));
    }

    private enum StatusKind
    {
        ChangedByAdmin,
    }

    [Theory]
    [InlineData("pushed with gh" + "p_0123456789abcdefghijklmnopqrstuvwxyz0123 today", "pushed with *** today")]
    [InlineData("github" + "_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz", "***")]
    [InlineData("key sk" + "_live_0123456789abcdefghij end", "key *** end")]
    [InlineData("key sk" + "_test_0123456789abcdefghij end", "key *** end")]
    public void A_bare_provider_token_is_masked_wherever_it_appears(string text, string expected) =>
        Assert.Equal(expected, AuditRedactor.RedactText(text));

    [Theory]
    [InlineData("the session was closed")]
    [InlineData("a private place and an open key")]
    [InlineData("sk_live_short")]
    public void Ordinary_words_that_only_look_similar_are_left_alone(string text) =>
        Assert.Equal(text, AuditRedactor.RedactText(text));
}
