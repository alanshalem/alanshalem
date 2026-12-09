using Blog.Application.Audit;

namespace Blog.Tests;

/// <summary>
/// The redactor against every word it knows, written in the ways real logs write them:
/// the rule is "no matter how it is spelled, the value never survives".
/// </summary>
public sealed class RedactionMatrixTests
{
    private const string Value = "v4lu3-0f-th3-s3cr3t";

    private static readonly string[] Words =
    [
        "password", "passwd", "passphrase", "pwd", "pass", "secret", "token", "api_key", "api-key", "apikey", "api key",
        "private_key", "private-key", "private key", "credential", "security_stamp", "securitystamp", "contraseña", "contrasena",
        "session", "otp",
    ];

    public static TheoryData<string> AllWords() => [.. Words];

    [Theory]
    [MemberData(nameof(AllWords))]
    public void Every_sensitive_word_is_masked_in_every_spelling_a_log_uses(string word)
    {
        // A bare "pass" is only a secret as a whole key (passed=true, bypass=1 are not): no suffix variants for it.
        var keys = word == "pass"
            ? new[] { word, word.ToUpperInvariant(), "x_" + word, "App:" + word }
            : new[] { word, word.ToUpperInvariant(), "x_" + word, word + "_value", "App:" + word, "my-" + word + "-1" };
        foreach (var key in keys)
        {
            foreach (var template in new[]
            {
                "{0}={1}", "{0}: {1}", "{0} = {1}", "{0}:{1}", "?a=1&{0}={1}&b=2", "{{\"{0}\":\"{1}\"}}", "{{'{0}': '{1}'}}", "Server=db;{0}={1};Timeout=5",
                "{0}=\"{1}\"", "{0}='{1}'", "level=warn {0}={1}, next=1",
            })
            {
                var text = string.Format(template, key, Value);
                var masked = AuditRedactor.RedactText(text);
                Assert.DoesNotContain(Value, masked, StringComparison.Ordinal);
                Assert.Contains(AuditRedactor.Mask, masked, StringComparison.Ordinal);
            }
        }
    }

    [Theory]
    [MemberData(nameof(AllWords))]
    public void A_key_that_names_a_sensitive_word_is_sensitive_and_its_structured_value_is_masked(string word)
    {
        foreach (var key in new[] { word.Replace(' ', '_'), word.ToUpperInvariant().Replace(' ', '_'), "my_" + word.Replace(' ', '_') + "_2" })
        {
            Assert.True(AuditRedactor.IsSensitiveKey(key), key);
            var json = AuditRedactor.ToRedactedJson(new Dictionary<string, object?> { [key] = Value, ["status"] = 400 });
            Assert.DoesNotContain(Value, json, StringComparison.Ordinal);
            Assert.Contains("\"status\":400", json, StringComparison.Ordinal);
        }
    }

    [Theory]
    [InlineData("status")]
    [InlineData("posts")]
    [InlineData("count")]
    [InlineData("slug")]
    [InlineData("truncated")]
    [InlineData("hotpot")]
    [InlineData("rotate")]
    public void An_ordinary_key_is_not_sensitive(string key) => Assert.False(AuditRedactor.IsSensitiveKey(key));

    [Theory]
    [InlineData("Authorization: Bearer abc.def.ghi")]
    [InlineData("authorization: Basic dXNlcjpwYXNz")]
    [InlineData("Authorization: Digest username=\"a\", response=\"b\"")]
    [InlineData("authorization: Token abcdef123456")]
    [InlineData("AUTHORIZATION=abcdef123456")]
    [InlineData("{\"authorization\":\"Bearer abc.def.ghi\"}")]
    [InlineData("{'Authorization': 'Basic dXNlcjpwYXNz'}")]
    [InlineData("headers: x=1; authorization=abcdef123456; y=2")]
    [InlineData("Proxy-Authorization: Basic dXNlcjpwYXNz")]
    public void The_authorization_header_never_survives_in_any_form(string text)
    {
        var masked = AuditRedactor.RedactText(text);

        Assert.Contains(AuditRedactor.Mask, masked, StringComparison.Ordinal);
        foreach (var credential in new[] { "abc.def.ghi", "dXNlcjpwYXNz", "abcdef123456", "response=\"b\"" })
        {
            Assert.DoesNotContain(credential, masked, StringComparison.Ordinal);
        }
    }

    [Theory]
    [InlineData("Cookie: a=1; b=2; c=3")]
    [InlineData("cookie: __Host-admin=abcdef")]
    [InlineData("Set-Cookie: id=abcdef; Secure; HttpOnly")]
    [InlineData("request headers\nCookie: theme=dark; id=abcdef\nAccept: */*")]
    public void A_cookie_header_is_masked_to_the_end_of_its_line(string text)
    {
        var masked = AuditRedactor.RedactText(text);

        Assert.DoesNotContain("abcdef", masked, StringComparison.Ordinal);
        Assert.DoesNotContain("theme=dark", masked, StringComparison.Ordinal);
        Assert.Contains(AuditRedactor.Mask, masked, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("https://user:pw@host/path", "https://user:***@host/path")]
    [InlineData("https://:pw@host/", "https://:***@host/")]
    [InlineData("https://tok@host/", "https://***@host/")]
    [InlineData("see https://example.com/a?b=1 and http://example.org", "see https://example.com/a?b=1 and http://example.org")]
    [InlineData("a user@example.com mail", "a user@example.com mail")]
    [InlineData("Bearer abc", "Bearer ***")]
    [InlineData("bearer   abc.def", "Bearer ***")]
    [InlineData("nothing sensitive here at all", "nothing sensitive here at all")]
    [InlineData("", "")]
    public void Urls_bearers_and_plain_text_are_masked_or_left_as_they_are(string text, string expected) =>
        Assert.Equal(expected, AuditRedactor.RedactText(text));

    [Fact]
    public void A_very_long_text_is_cut_before_it_is_searched_and_nested_details_are_walked()
    {
        var long_ = new string('a', AuditRedactor.MaxTextLength + 500);

        Assert.Equal(AuditRedactor.MaxTextLength, AuditRedactor.RedactText(long_).Length);
        var json = AuditRedactor.ToRedactedJson(new Dictionary<string, object?>
        {
            ["outer"] = new Dictionary<string, object?> { ["password"] = Value, ["list"] = new object?[] { "token=" + Value, 3, null, true } },
            ["when"] = new DateTime(2026, 12, 9, 0, 0, 0, DateTimeKind.Utc),
            ["plain"] = new { name = "ana", secret = Value },
        });

        Assert.DoesNotContain(Value, json, StringComparison.Ordinal);
        Assert.Contains("ana", json, StringComparison.Ordinal);
        Assert.Null(AuditRedactor.ToRedactedJson(null));
        Assert.Null(AuditRedactor.ToRedactedJson(new Dictionary<string, object?>()));
    }
}
