using Blog.Api.Http;
using Blog.Api.Audit;
using Blog.Api.Security;
using System.Text.Json;
using Blog.Application.Reads;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Mvc;

namespace Blog.Api.Endpoints;

public static class ReadsEndpoints
{
    /// <summary>The report of reads per post, language and day, inside the /api/admin group (session cookie).</summary>
    public static RouteGroupBuilder MapAdminReadsEndpoints(this RouteGroupBuilder admin)
    {
        admin.MapGet("/reads", (int? days, ReadsReportService service, CancellationToken ct) => service.GetAsync(days, ct));
        return admin;
    }

    /// <summary>
    /// The public beacon the post pages fire after the reader has had the page on screen for a few seconds. No cookie is read
    /// or set and nothing about the visitor is stored (see <see cref="ReadService"/> and docs/ARCHITECTURE.md "Reads per
    /// post"). It answers 204 to everything it receives, counted or not (a bot, a draft, an unknown slug, a repeat, a body that is
    /// not JSON, an array, the wrong types, too deep, a database that is down: the failure is logged, never shown), so it says
    /// nothing about which posts exist or why a visit was not counted. The exceptions are the transport's own: 429 from the rate
    /// limit (30 a minute per IPv4 address or IPv6 /64) and 413 when a body is over about a kilobyte. The body is read by hand,
    /// so the content type never matters (no 415). It has no session to forge, so the CSRF header does not apply (Program.cs);
    /// instead a visit counts only when the browser says it is same-origin (Sec-Fetch-Site and, when present, an Origin that is
    /// the site's own), has not asked for Do Not Track or Global Privacy Control, and is not a bot.
    /// </summary>
    public static IEndpointRouteBuilder MapPublicReadEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapPost(PublicPath, async (HttpContext http, ReadService service, ILoggerFactory loggers, CancellationToken ct) =>
        {
            try
            {
                if (IsCountable(http.Request) && await ReadBodyAsync(http.Request, ct) is { } request)
                {
                    await service.RecordAsync(request, new ReadVisit(ClientIp.NetworkOfClient(http), http.Request.Headers.UserAgent.ToString()), ct);
                }
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // A counter must never show an error to a reader: it is the operator's to see (the system screen).
                loggers.CreateLogger("Blog.Api.Endpoints.ReadsEndpoints").LogError(exception, "Could not record a read.");
            }

            return Results.NoContent();
        })
        .WithMetadata(new RequestSizeLimitAttribute(MaxBodyBytes))
        .RequireRateLimiting(ReadsRateLimit.PolicyName)
        .NotAudited("public beacon: no session, nothing of the visitor is stored");

        return app;
    }

    /// <summary>The beacon sends two short strings: a kilobyte is plenty and caps what a stranger can make the API read.</summary>
    public const int MaxBodyBytes = 1024;

    private static readonly JsonDocumentOptions BodyOptions = new() { MaxDepth = 4 };

    /// <summary>The language and slug, or null for anything else (no JSON, not an object, other types, too deep, too long).</summary>
    private static async Task<ReadRequest?> ReadBodyAsync(HttpRequest request, CancellationToken cancellationToken)
    {
        if (request.ContentLength is > MaxBodyBytes)
        {
            return null;
        }

        try
        {
            var buffer = new byte[MaxBodyBytes + 1];
            var length = 0;
            int read;
            while (length < buffer.Length && (read = await request.Body.ReadAsync(buffer.AsMemory(length), cancellationToken)) > 0)
            {
                length += read;
            }

            if (length is 0 or > MaxBodyBytes)
            {
                return null;
            }

            using var document = JsonDocument.Parse(buffer.AsMemory(0, length), BodyOptions);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object
                || !root.TryGetProperty("lang", out var lang) || lang.ValueKind != JsonValueKind.String
                || !root.TryGetProperty("slug", out var slug) || slug.ValueKind != JsonValueKind.String)
            {
                return null;
            }

            return new ReadRequest(lang.GetString(), slug.GetString());
        }
        catch (Exception exception) when (exception is JsonException or BadHttpRequestException or InvalidOperationException)
        {
            return null;
        }
    }

    /// <summary>The path Caddy forwards and the site's script posts to.</summary>
    public const string PublicPath = "/api/reads";

    /// <summary>
    /// A cross-site browser request, an Origin that is not this site's (compared by host and port: the scheme is whatever the
    /// proxies in front say it is), Do Not Track and Global Privacy Control are not counted. Requests that carry neither
    /// Sec-Fetch-Site nor Origin (not a browser) are left to the bot filter.
    /// </summary>
    internal static bool IsCountable(HttpRequest request)
    {
        var headers = request.Headers;
        if ((headers.TryGetValue("Sec-Fetch-Site", out var site) && site != "same-origin")
            || headers["DNT"] == "1"
            || headers["Sec-GPC"] == "1")
        {
            return false;
        }

        if (headers.TryGetValue("Origin", out var origin) && origin.Count > 0)
        {
            if (!Uri.TryCreate(origin.ToString(), UriKind.Absolute, out var uri)
                || !string.Equals(uri.Host, request.Host.Host, StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            // A default port in the Origin matches a Host without one (or with the scheme's own); an explicit one has to be equal.
            return uri.IsDefaultPort ? request.Host.Port is null or 80 or 443 : request.Host.Port == uri.Port;
        }

        return true;
    }
}
