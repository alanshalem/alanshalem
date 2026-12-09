using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Blog.Application.Abstractions;
using Blog.Application.Audit;
using Blog.Application.Health;

namespace Blog.Infrastructure.Health;

/// <summary>
/// The background job behind the system screen's error list: every few seconds it writes the queued warnings and
/// errors to <c>error_event</c>, and every hour it prunes the table to thirty days and five thousand rows. Each run
/// that had something to do is recorded in <c>job_run</c>, so the screen shows when it last worked and why it last failed.
/// A failure is logged to the files only (capturing is switched off while it writes) and retried on the next run; events
/// that cannot be written stay in the log files. Program.cs starts it, next to the queue and the provider it serves.
/// </summary>
public sealed class ErrorEventWriter(ErrorEventQueue queue, ErrorEventStore store, IJobRunRecorder jobs, ILogger<ErrorEventWriter> logger)
    : BackgroundService
{
    private const int BatchSize = 500;

    /// <summary>How often the queue is written.</summary>
    public TimeSpan FlushInterval { get; init; } = TimeSpan.FromSeconds(5);

    /// <summary>How often the table is pruned. Also once at startup.</summary>
    public TimeSpan PruneInterval { get; init; } = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var nextPrune = DateTime.UtcNow;
        while (!stoppingToken.IsCancellationRequested)
        {
            await FlushOnceAsync();

            if (DateTime.UtcNow >= nextPrune)
            {
                await PruneOnceAsync(stoppingToken);
                nextPrune = DateTime.UtcNow + PruneInterval;
            }

            try
            {
                await Task.Delay(FlushInterval, stoppingToken);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }

        // What arrived while stopping still gets written.
        await FlushOnceAsync();
    }

    /// <summary>Writes what is queued now. Never throws.</summary>
    public async Task FlushOnceAsync()
    {
        using var suppressed = ErrorEventQueue.Suppress();
        var batch = queue.Drain(BatchSize);
        if (batch.Count == 0)
        {
            return;
        }

        var started = DateTime.UtcNow;
        try
        {
            // Not cancellable: the batch is already out of the queue, and cancelling the write on shutdown would lose it.
            var written = await store.WriteAsync(batch, CancellationToken.None);
            await jobs.RecordAsync(BackgroundJobs.ErrorEvents, started, true, Elapsed(started), $"{written} written", CancellationToken.None);
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Could not write {Count} error events to the database.", batch.Count);
            await jobs.RecordAsync(BackgroundJobs.ErrorEvents, started, false, Elapsed(started), Describe(exception), CancellationToken.None);
        }
    }

    /// <summary>Prunes the table to its retention window and its row cap. Never throws.</summary>
    public async Task PruneOnceAsync(CancellationToken cancellationToken)
    {
        using var suppressed = ErrorEventQueue.Suppress();
        var started = DateTime.UtcNow;
        try
        {
            var removed = await store.PruneAsync(started, cancellationToken);
            await jobs.RecordAsync(BackgroundJobs.ErrorEventsPrune, started, true, Elapsed(started), $"{removed} deleted", cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // The API is stopping.
        }
        catch (Exception exception)
        {
            logger.LogWarning(exception, "Could not prune the error events table.");
            await jobs.RecordAsync(BackgroundJobs.ErrorEventsPrune, started, false, Elapsed(started), Describe(exception), CancellationToken.None);
        }
    }

    private static int Elapsed(DateTime startedUtc) => (int)Math.Min((DateTime.UtcNow - startedUtc).TotalMilliseconds, int.MaxValue);

    internal static string Describe(Exception exception) => AuditRedactor.RedactText($"{exception.GetType().Name}: {exception.Message}");
}
