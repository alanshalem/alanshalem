using Blog.Application.Abstractions;
using Blog.Domain;

namespace Blog.Application.Health;

public sealed record ErrorEventDto(Guid Id, DateTime AtUtc, string Level, string? Source, string Message, string? Exception, string? RequestPath);

/// <param name="Status"><c>neverRan</c>, <c>failing</c>, <c>stalled</c> or <c>ok</c> (<see cref="BackgroundJobs.StatusOf"/>).</param>
/// <param name="ExpectedEverySeconds">Null for a job that runs when something happens.</param>
public sealed record JobStatusDto(
    string Name, string Status, int? ExpectedEverySeconds, DateTime? LastRunAtUtc, bool? Succeeded, int? DurationMs, string? Message);

/// <summary>What the system screen shows besides the backup card: the recent errors and the background jobs.</summary>
/// <param name="Errors">The newest events of the level asked for, at most <see cref="SystemHealthService.RecentShown"/>.</param>
public sealed record SystemHealthDto(
    IReadOnlyList<ErrorEventDto> Errors,
    int ErrorsLast24Hours,
    int WarningsLast24Hours,
    IReadOnlyList<JobStatusDto> Jobs,
    int RetentionDays,
    int MaxEvents);

public sealed class SystemHealthService(IErrorEventRepository errors, IJobRunRepository jobs, IClock clock)
{
    public const int RecentShown = 100;

    /// <summary>How long an event is kept (the prune job deletes older ones).</summary>
    public const int RetentionDays = 30;

    /// <summary>The most events kept, whatever their age: a storm of errors cannot fill the disk.</summary>
    public const int MaxEvents = 5_000;

    private static readonly string[] ErrorLevelNames = [ErrorLevels.Error, ErrorLevels.Critical];
    private static readonly string[] WarningLevelNames = [ErrorLevels.Warning];
    private static readonly string[] EveryLevel = [ErrorLevels.Warning, ErrorLevels.Error, ErrorLevels.Critical];

    /// <param name="level"><c>error</c> (errors and critical), <c>warning</c>, or null for all.</param>
    /// <exception cref="DomainException">If the level is not one of those.</exception>
    public async Task<SystemHealthDto> GetAsync(string? level, CancellationToken cancellationToken)
    {
        var shown = level switch
        {
            null => EveryLevel,
            "error" => ErrorLevelNames,
            "warning" => WarningLevelNames,
            _ => throw new DomainException(MessageKeys.HealthInvalidLevel),
        };

        var now = clock.UtcNow;
        var dayAgo = now.AddDays(-1);
        var recent = await errors.RecentAsync(shown, RecentShown, cancellationToken);
        var errorCount = await errors.CountSinceAsync(ErrorLevelNames, dayAgo, cancellationToken);
        var warningCount = await errors.CountSinceAsync(WarningLevelNames, dayAgo, cancellationToken);

        var runs = (await jobs.ListAsync(cancellationToken)).ToDictionary(run => run.Name, StringComparer.Ordinal);
        var statuses = BackgroundJobs.All.Select(job =>
        {
            runs.TryGetValue(job.Name, out var run);
            return new JobStatusDto(
                job.Name,
                BackgroundJobs.StatusOf(run?.LastRunAtUtc, run?.Succeeded, job.ExpectedEvery, now),
                job.ExpectedEvery is { } every ? (int)every.TotalSeconds : null,
                run?.LastRunAtUtc,
                run?.Succeeded,
                run?.DurationMs,
                run?.Message);
        }).ToList();

        return new SystemHealthDto(
            [.. recent.Select(item => new ErrorEventDto(item.Id, item.AtUtc, item.Level, item.Source, item.Message, item.Exception, item.RequestPath))],
            errorCount,
            warningCount,
            statuses,
            RetentionDays,
            MaxEvents);
    }
}
