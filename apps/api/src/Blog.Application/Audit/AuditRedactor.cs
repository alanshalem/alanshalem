using System.Collections;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Blog.Application.Audit;

/// <summary>
/// Masks what must never be stored before anything reaches the audit log or the error table.
/// </summary>
/// <remarks>
/// Two doors, one rule. Structured details are walked key by key, and any key that names a secret (a password, a token,
/// a cookie, a hash...) has its value replaced, at any depth, whatever its prefix (<c>CAPTCHA_SECRET</c>,
/// <c>newPassword</c>). Free text (a log message, an exception, a string detail) is searched for a secret-looking key
/// followed by <c>=</c> or <c>:</c> (connection strings, query strings, JSON, YAML, headers, quoted or not), for the
/// Authorization and Cookie headers (Basic credentials included), for a bearer token and for the password in a URL's
/// user info: the key stays, the value goes. It errs on the side of masking: a harmless value hidden by mistake costs
/// nothing, a password stored by mistake has to be hunted down in every backup of the database.
/// </remarks>
public static partial class AuditRedactor
{
    /// <summary>What a masked value becomes.</summary>
    public const string Mask = "***";

    /// <summary>Longer text is cut before it is searched: the search must not be a way to make the API spin.</summary>
    public const int MaxTextLength = 16_384;

    private const int TimeoutMilliseconds = 250;
    private const string TooComplex = "[redacted: the text could not be checked]";

    [GeneratedRegex(
        "pass(word|wd)?|pwd|contrase|secret|token|confirm|api[-_ ]?key|private[-_ ]?key|credential|cookie|authorization|hash|security[-_]?stamp|session|(?<![a-z])otp(?![a-z])",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant,
        TimeoutMilliseconds)]
    private static partial Regex SensitiveKey();

    // The whole header value, to the end of the line: a cookie can hold several.
    [GeneratedRegex(@"(?<![A-Za-z0-9])((?:set-)?cookie\s*:\s*)[^\r\n]*", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeoutMilliseconds)]
    private static partial Regex CookieHeader();

    [GeneratedRegex(
        @"(?<![A-Za-z0-9])(authorization[""']?\s*[:=]\s*[""']?)(?:digest\s+[^\r\n]*|(?:(?:bearer|basic|token)\s+)?[^\s,;""'}]+)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant,
        TimeoutMilliseconds)]
    private static partial Regex AuthorizationHeader();

    // A key that contains one of the secret words (any prefix or suffix: db_password, newPassword, x-api-key), an optional
    // closing quote (JSON), = or :, then a quoted value or one that runs to a separator.
    [GeneratedRegex(
        @"(\b[\w.-]*?(?:password|passwd|passphrase|pwd|secret|token|api[-_ ]?key|private[-_ ]?key|credential|security[-_]?stamp|contrase(?:ñ|n)a|pass(?=[""']?\s*[:=])|session|(?<![A-Za-z])otp(?![A-Za-z]))[\w.-]*?[""']?\s*[:=]\s*)(?:""[^""]*""|'[^']*'|[^;,\s""'}&\]]+)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant,
        TimeoutMilliseconds)]
    private static partial Regex Assignment();

    // user:password@, :password@ (no user) and a lone token@: whatever sits before an @ in the authority of a URL.
    [GeneratedRegex(@"(?<=://)([^/\s:@]*)(:[^@\s/]*)?@", RegexOptions.CultureInvariant, TimeoutMilliseconds)]
    private static partial Regex UrlUserInfo();

    [GeneratedRegex(@"(?<![A-Za-z0-9])Bearer\s+[A-Za-z0-9\-._~+/]+=*", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant, TimeoutMilliseconds)]
    private static partial Regex BearerToken();

    // Provider tokens that are sensitive wherever they appear, with no key in front of them: GitHub (classic and fine-grained)
    // and Stripe-style live and test keys. The length floors keep a word that merely starts like one from matching.
    [GeneratedRegex(
        @"(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|sk_(?:live|test)_[A-Za-z0-9]{16,})",
        RegexOptions.CultureInvariant,
        TimeoutMilliseconds)]
    private static partial Regex ProviderToken();

    /// <summary>Whether a key names something that must never be stored.</summary>
    public static bool IsSensitiveKey(string key) => SensitiveKey().IsMatch(key);

    /// <summary>The details as redacted JSON, or null when there are none.</summary>
    public static string? ToRedactedJson(IReadOnlyDictionary<string, object?>? details)
    {
        if (details is null || details.Count == 0)
        {
            return null;
        }

        var root = new JsonObject();
        foreach (var (key, value) in details)
        {
            root[key] = IsSensitiveKey(key) ? JsonValue.Create(Mask) : ToNode(value);
        }

        return root.ToJsonString();
    }

    /// <summary>The text with every secret it carries masked (and cut to <see cref="MaxTextLength"/>).</summary>
    public static string RedactText(string text)
    {
        if (string.IsNullOrEmpty(text))
        {
            return text;
        }

        if (text.Length > MaxTextLength)
        {
            text = text[..MaxTextLength];
        }

        try
        {
            text = CookieHeader().Replace(text, "$1" + Mask);
            text = AuthorizationHeader().Replace(text, "$1" + Mask);
            text = Assignment().Replace(text, MaskValue);
            text = UrlUserInfo().Replace(text, MaskUserInfo);
            text = BearerToken().Replace(text, "Bearer " + Mask);
            return ProviderToken().Replace(text, Mask);
        }
        catch (RegexMatchTimeoutException)
        {
            return TooComplex;
        }
    }

    private static string MaskUserInfo(Match match) =>
        match.Groups[2].Success ? $"{match.Groups[1].Value}:{Mask}@" : $"{Mask}@";

    private static string MaskValue(Match match)
    {
        var value = match.Value[match.Groups[1].Length..];
        var masked = value[0] is '"' or '\'' ? $"{value[0]}{Mask}{value[0]}" : Mask;
        return match.Groups[1].Value + masked;
    }

    private static JsonNode? ToNode(object? value)
    {
        switch (value)
        {
            case null:
                return null;
            case JsonNode node:
                return Walk(node.DeepClone());
            case string text:
                return JsonValue.Create(RedactText(text));
            case IDictionary dictionary:
                {
                    var result = new JsonObject();
                    foreach (DictionaryEntry entry in dictionary)
                    {
                        var key = Convert.ToString(entry.Key, CultureInfo.InvariantCulture) ?? string.Empty;
                        result[key] = IsSensitiveKey(key) ? JsonValue.Create(Mask) : ToNode(entry.Value);
                    }

                    return result;
                }

            case IEnumerable sequence:
                {
                    var array = new JsonArray();
                    foreach (var item in sequence)
                    {
                        array.Add(ToNode(item));
                    }

                    return array;
                }

            default:
                // Numbers, booleans, dates, guids, enums (by name) and plain objects. A plain object goes through the
                // serializer and is then walked like a dictionary, so its properties are checked too.
                return Walk(JsonSerializer.SerializeToNode(value, value.GetType(), SerializerOptions));
        }
    }

    /// <summary>Masks, at any depth, the values under a sensitive key and the secrets inside any text.</summary>
    private static JsonNode? Walk(JsonNode? node)
    {
        switch (node)
        {
            case JsonObject obj:
                foreach (var key in obj.Select(property => property.Key).ToList())
                {
                    var child = obj[key];
                    var walked = IsSensitiveKey(key) ? JsonValue.Create(Mask) : Walk(child);
                    if (!ReferenceEquals(child, walked))
                    {
                        obj[key] = walked;
                    }
                }

                return obj;
            case JsonArray array:
                for (var index = 0; index < array.Count; index++)
                {
                    var child = array[index];
                    var walked = Walk(child);
                    if (!ReferenceEquals(child, walked))
                    {
                        array[index] = walked;
                    }
                }

                return array;
            case JsonValue leaf when leaf.TryGetValue<string>(out var text):
                return JsonValue.Create(RedactText(text));
            default:
                return node;
        }
    }

    private static readonly JsonSerializerOptions SerializerOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        Converters = { new System.Text.Json.Serialization.JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };
}
