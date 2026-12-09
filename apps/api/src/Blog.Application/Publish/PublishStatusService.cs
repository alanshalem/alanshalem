using Blog.Application.Abstractions;
using Blog.Application.Audit;
using Blog.Domain;

namespace Blog.Application.Publish;

/// <summary>One build the builder went through, as its status route reports it.</summary>
/// <param name="Release">The folder it published; null when it failed (the site kept its previous release).</param>
/// <param name="Detail">What it did, or why it failed (the end of the build's output).</param>
public sealed record BuilderBuild(DateTime StartedAtUtc, DateTime FinishedAtUtc, bool Ok, int DurationMs, string? Release, string Detail);

/// <summary>What the builder's status route says: the published release, whether it is building, and its latest builds, newest first.</summary>
public sealed record BuilderReport(string? Active, string? Version, bool Busy, IReadOnlyList<BuilderBuild> History);

/// <summary>The API's last request for a rebuild: when, whether the builder accepted it, and if not why.</summary>
public sealed record BuildRequest(DateTime AtUtc, bool Accepted, string? Error);

/// <param name="State"><c>publishing</c>, <c>published</c>, <c>failed</c> or <c>unknown</c>.</param>
/// <param name="BuilderReachable">Whether the builder answered as the builder.</param>
/// <param name="Active">The release the site is serving now.</param>
/// <param name="RequestedAtUtc">When the API last asked for a rebuild (since it started).</param>
/// <param name="RequestError">Why the last request did not reach the builder, when that is what is wrong.</param>
/// <param name="History">The latest builds, newest first.</param>
public sealed record PublishStatusDto(
    string State,
    bool BuilderReachable,
    string? Active,
    DateTime? RequestedAtUtc,
    string? RequestError,
    IReadOnlyList<BuildDto> History);

public sealed record BuildDto(DateTime StartedAtUtc, DateTime FinishedAtUtc, bool Ok, int DurationMs, string? Release, string Detail);

/// <summary>
/// Whether the site was updated after the admin saved, and a way to publish again. The builder keeps the history of its
/// builds (it is the one that knows how they ended); the API adds what only it knows: the request it sent, and whether the
/// builder got it. A request nobody answered with a build yet is "publishing"; one the builder never got means the site is
/// stale, which is "failed" even though no build ran.
/// </summary>
public sealed class PublishStatusService(ISiteBuilderStatus builder, IBuildRequestLog requests, ISiteBuildTrigger trigger)
{
    /// <summary>A build's detail is the end of the builder's output: masked, and cut to this.</summary>
    public const int MaxDetailLength = 2_000;

    public async Task<PublishStatusDto> GetAsync(CancellationToken cancellationToken)
    {
        var report = await builder.GetReportAsync(cancellationToken);
        var request = requests.Last;
        var latest = (report?.History.Count > 0 ? report.History[0] : null);
        var requestAfterBuild = request is not null && (latest is null || request.AtUtc > latest.FinishedAtUtc);

        var state =
            report?.Busy == true || (requestAfterBuild && request!.Accepted) ? "publishing"
            : requestAfterBuild ? "failed"
            : latest is null ? "unknown"
            : latest.Ok ? "published"
            : "failed";

        return new PublishStatusDto(
            state,
            report is not null,
            report?.Active,
            request?.AtUtc,
            requestAfterBuild && !request!.Accepted ? Cut(request.Error) : null,
            [.. (report?.History ?? []).Select(build => new BuildDto(
                build.StartedAtUtc, build.FinishedAtUtc, build.Ok, build.DurationMs, build.Release, Cut(build.Detail) ?? string.Empty))]);
    }

    /// <summary>
    /// Asks for a rebuild now (the admin's "publish again") through the durable trigger: if the builder does not take it,
    /// the request stays pending and the worker retries it every minute.
    /// </summary>
    /// <exception cref="ServiceUnavailableException">If the builder refused it right now (it will be retried).</exception>
    public async Task<PublishStatusDto> PublishAgainAsync(CancellationToken cancellationToken)
    {
        var before = requests.Last;
        await trigger.RequestBuildAsync(cancellationToken);

        // Only this request's answer counts: an older refusal is not this one's.
        if (requests.Last is { Accepted: false } latest && !ReferenceEquals(latest, before))
        {
            throw new ServiceUnavailableException(MessageKeys.PublishBuilderUnavailable);
        }

        return await GetAsync(cancellationToken);
    }

    private static string? Cut(string? text)
    {
        if (text is null)
        {
            return null;
        }

        var masked = AuditRedactor.RedactText(text);
        return masked.Length <= MaxDetailLength ? masked : masked[..MaxDetailLength];
    }
}
