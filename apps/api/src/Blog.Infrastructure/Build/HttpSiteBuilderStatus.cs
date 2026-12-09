using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json;
using Blog.Application.Abstractions;
using Blog.Application.Publish;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Blog.Infrastructure.Build;

/// <summary>
/// The builder's status for the admin: GET {Builder:Url}/status with the builder token (the published release, whether it
/// is building and the history of its latest builds). Never throws: a builder that is down, slow, refuses the token or
/// answers something else is null.
/// </summary>
internal sealed class HttpSiteBuilderStatus(HttpClient http, IOptions<BuilderOptions> options, ILogger<HttpSiteBuilderStatus> logger) : ISiteBuilderStatus
{
    public async Task<BuilderReport?> GetReportAsync(CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(options.Value.Url))
        {
            return null;
        }

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, $"{options.Value.Url.TrimEnd('/')}/status");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Value.Token);
            using var response = await http.SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("The builder answered {StatusCode} to a status request.", (int)response.StatusCode);
                return null;
            }

            using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
            return Parse(document.RootElement);
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException)
        {
            logger.LogWarning(exception, "Could not read the builder's status.");
            return null;
        }
    }

    /// <summary>The report, or null when the body is not what the builder writes. A build record that is not well formed is dropped.</summary>
    internal static BuilderReport? Parse(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("busy", out var busy) || busy.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
        {
            return null;
        }

        var history = new List<BuilderBuild>();
        if (root.TryGetProperty("history", out var items) && items.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in items.EnumerateArray())
            {
                if (Build(item) is { } build)
                {
                    history.Add(build);
                }
            }
        }

        return new BuilderReport(Text(root, "active"), Text(root, "version"), busy.GetBoolean(), history);
    }

    private static BuilderBuild? Build(JsonElement item)
    {
        if (item.ValueKind != JsonValueKind.Object
            || Date(item, "startedAt") is not { } started
            || Date(item, "finishedAt") is not { } finished
            || !item.TryGetProperty("ok", out var ok) || ok.ValueKind is not (JsonValueKind.True or JsonValueKind.False)
            || !item.TryGetProperty("durationMs", out var duration) || !duration.TryGetInt32(out var milliseconds) || milliseconds < 0
            || Text(item, "detail") is not { } detail)
        {
            return null;
        }

        return new BuilderBuild(started, finished, ok.GetBoolean(), milliseconds, Text(item, "release"), detail);
    }

    private static string? Text(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static DateTime? Date(JsonElement element, string name) =>
        Text(element, name) is { } text
        && DateTime.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var date)
            ? DateTime.SpecifyKind(date, DateTimeKind.Utc)
            : null;
}
