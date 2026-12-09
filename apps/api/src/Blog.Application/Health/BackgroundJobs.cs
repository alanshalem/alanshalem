namespace Blog.Application.Health;

/// <summary>A background job the system screen lists: its name (the key of its row in <c>job_run</c>) and how often it should run.</summary>
/// <param name="Name">The row's key.</param>
/// <param name="ExpectedEvery">Null for a job that runs when something happens, not on a schedule.</param>
public sealed record BackgroundJob(string Name, TimeSpan? ExpectedEvery);

/// <summary>The jobs of this API and their health.</summary>
public static class BackgroundJobs
{
    /// <summary>Publishes the scheduled drafts whose time has come (every 30 seconds).</summary>
    public const string ScheduledPublishing = "scheduled-publishing";

    /// <summary>Retries the site rebuild the builder did not accept (every minute).</summary>
    public const string SiteRebuildRetry = "site-rebuild-retry";

    /// <summary>Transcodes an uploaded video (when one is uploaded).</summary>
    public const string VideoProcessing = "video-processing";

    /// <summary>Writes the queued warnings and errors to the table the system screen reads (whenever there are some).</summary>
    public const string ErrorEvents = "error-events";

    /// <summary>Prunes that table to its retention window and its row cap (hourly).</summary>
    public const string ErrorEventsPrune = "error-events-prune";

    public static readonly IReadOnlyList<BackgroundJob> All =
    [
        new(ScheduledPublishing, TimeSpan.FromSeconds(30)),
        new(SiteRebuildRetry, TimeSpan.FromMinutes(1)),
        new(VideoProcessing, null),
        new(ErrorEvents, null),
        new(ErrorEventsPrune, TimeSpan.FromHours(1)),
    ];

    /// <summary>A job that has not run for this many times its interval has stopped.</summary>
    public const int MissedRunsBeforeStalled = 2;

    public static readonly TimeSpan Grace = TimeSpan.FromMinutes(5);

    /// <returns><c>neverRan</c>, <c>failing</c> (its last run failed), <c>stalled</c> (it should have run again by now) or <c>ok</c>.</returns>
    public static string StatusOf(DateTime? lastRunAtUtc, bool? succeeded, TimeSpan? expectedEvery, DateTime nowUtc)
    {
        if (lastRunAtUtc is not { } lastRun)
        {
            return "neverRan";
        }

        if (succeeded == false)
        {
            return "failing";
        }

        return expectedEvery is { } every && nowUtc - lastRun > (every * MissedRunsBeforeStalled) + Grace ? "stalled" : "ok";
    }
}
