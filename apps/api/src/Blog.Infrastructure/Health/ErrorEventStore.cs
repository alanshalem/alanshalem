using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Blog.Application.Health;
using Blog.Domain;
using Blog.Infrastructure.Persistence;

namespace Blog.Infrastructure.Health;

/// <summary>
/// Writes and prunes <c>error_event</c>: thirty days, five thousand rows at most. Every call runs on its own
/// scope and <c>DbContext</c>, with capturing switched off (<see cref="ErrorEventQueue.Suppress"/>), so a failure here
/// goes to the log files only and is never fed back into the table it failed to write.
/// </summary>
public class ErrorEventStore(IServiceScopeFactory scopes)
{
    public const int DefaultTrimEvery = 500;

    // Rows written since the last trim; -1 until the first write, which trims whatever an earlier run left behind.
    private int _writtenSinceTrim = -1;

    /// <summary>How long an event is kept.</summary>
    public static TimeSpan Retention { get; } = TimeSpan.FromDays(SystemHealthService.RetentionDays);

    /// <summary>The most rows kept, whatever their age: a storm of errors cannot fill the disk.</summary>
    public int MaxRows { get; init; } = SystemHealthService.MaxEvents;

    /// <summary>
    /// How many rows may be written between two trims to <see cref="MaxRows"/>. The hourly prune is too slow for an error
    /// storm, so the writes trim the table themselves: it never holds more than <c>MaxRows + TrimEvery - 1</c> rows, at the
    /// cost of one cheap delete every few hundred inserts.
    /// </summary>
    public int TrimEvery { get; init; } = DefaultTrimEvery;

    /// <returns>How many events were written.</returns>
    public virtual async Task<int> WriteAsync(IReadOnlyCollection<ErrorEvent> events, CancellationToken cancellationToken)
    {
        if (events.Count == 0)
        {
            return 0;
        }

        using var suppressed = ErrorEventQueue.Suppress();
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BlogDbContext>();
        db.ErrorEvents.AddRange(events);
        await db.SaveChangesAsync(cancellationToken);

        var previous = Interlocked.CompareExchange(ref _writtenSinceTrim, 0, -1);
        var written = previous == -1 ? int.MaxValue : Interlocked.Add(ref _writtenSinceTrim, events.Count);
        if (written >= TrimEvery)
        {
            Interlocked.Exchange(ref _writtenSinceTrim, 0);
            await TrimToCapAsync(db, cancellationToken);
        }

        return events.Count;
    }

    /// <summary>Deletes what is past the retention window or past the row cap.</summary>
    /// <returns>How many rows went.</returns>
    public virtual async Task<int> PruneAsync(DateTime nowUtc, CancellationToken cancellationToken)
    {
        using var suppressed = ErrorEventQueue.Suppress();
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BlogDbContext>();

        var cutoff = nowUtc - Retention;
        var capEdge = await CapEdgeAsync(db, cancellationToken);
        var removed = await db.ErrorEvents.Where(item => item.AtUtc < cutoff).ExecuteDeleteAsync(cancellationToken);
        if (capEdge is { } edge)
        {
            removed += await db.ErrorEvents.Where(item => item.AtUtc <= edge).ExecuteDeleteAsync(cancellationToken);
        }

        return removed;
    }

    /// <summary>The newest row past the cap, by time: it and everything older go. Null under the cap.</summary>
    private Task<DateTime?> CapEdgeAsync(BlogDbContext db, CancellationToken cancellationToken) =>
        db.ErrorEvents.AsNoTracking()
            .OrderByDescending(item => item.AtUtc)
            .ThenByDescending(item => item.Id)
            .Skip(MaxRows)
            .Select(item => (DateTime?)item.AtUtc)
            .FirstOrDefaultAsync(cancellationToken);

    private async Task TrimToCapAsync(BlogDbContext db, CancellationToken cancellationToken)
    {
        if (await CapEdgeAsync(db, cancellationToken) is { } edge)
        {
            await db.ErrorEvents.Where(item => item.AtUtc <= edge).ExecuteDeleteAsync(cancellationToken);
        }
    }
}
