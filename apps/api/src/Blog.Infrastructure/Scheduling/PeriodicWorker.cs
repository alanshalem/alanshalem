using Blog.Application.Abstractions;
using Blog.Infrastructure.Health;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Blog.Infrastructure.Scheduling;

/// <summary>
/// A background job that runs as soon as the API starts (catching up on what was left while it was down) and then
/// every <see cref="Period"/>. A failed round is logged and retried on the next one: if the exception escaped from
/// here, .NET would stop the whole API.
/// </summary>
internal abstract class PeriodicWorker(ILogger logger, IJobRunRecorder? jobs = null) : BackgroundService
{
    /// <summary>The name its last run is kept under for the system screen (<c>BackgroundJobs</c>); null = not recorded.</summary>
    protected virtual string? JobName => null;

    protected abstract TimeSpan Period { get; }

    /// <summary>What it does, for the log of a failed round (e.g. "scheduled posts check").</summary>
    protected abstract string Work { get; }

    protected abstract Task RunOnceAsync(CancellationToken cancellationToken);

    private Task RecordAsync(DateTime startedUtc, bool succeeded, string? message) =>
        jobs is not null && JobName is { } name
            ? jobs.RecordAsync(name, startedUtc, succeeded, (int)Math.Min((DateTime.UtcNow - startedUtc).TotalMilliseconds, int.MaxValue), message, CancellationToken.None)
            : Task.CompletedTask;

    protected sealed override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Period);
        try
        {
            do
            {
                var started = DateTime.UtcNow;
                try
                {
                    await RunOnceAsync(stoppingToken);
                    await RecordAsync(started, true, null);
                }
                catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
                {
                    // For example, the database does not answer.
                    logger.LogError(exception, "Background work failed ({Work}); retrying in {Interval}.", Work, Period);
                    await RecordAsync(started, false, ErrorEventWriter.Describe(exception));
                }
            }
            while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // The API is shutting down.
        }
    }
}
