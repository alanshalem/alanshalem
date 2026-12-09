using System.Threading.Channels;
using Blog.Domain;

namespace Blog.Infrastructure.Health;

/// <summary>
/// The warnings and errors waiting to be written to <c>error_event</c>. The logger hands events over here and
/// returns at once; <see cref="ErrorEventWriter"/> writes them in batches. Bounded: when the database is down and events
/// pile up, the oldest are dropped first (the container logs still have them all), so memory never grows without limit.
/// </summary>
/// <remarks>
/// While the writer itself writes, capturing is switched off for that call chain (<see cref="Suppress"/>). Otherwise a
/// failing write would log an error, the error would be queued, the next write would fail and log again, forever.
/// </remarks>
public sealed class ErrorEventQueue
{
    public const int Capacity = 1_000;

    private static readonly AsyncLocal<bool> Suppressed = new();

    private readonly Channel<ErrorEvent> _channel = Channel.CreateBounded<ErrorEvent>(
        new BoundedChannelOptions(Capacity) { FullMode = BoundedChannelFullMode.DropOldest, SingleReader = true });

    /// <summary>Whether capturing is switched off for the current call chain.</summary>
    public static bool IsSuppressed => Suppressed.Value;

    /// <summary>Switches capturing off until the returned scope is disposed.</summary>
    public static IDisposable Suppress()
    {
        var previous = Suppressed.Value;
        Suppressed.Value = true;
        return new Restore(previous);
    }

    /// <summary>Queues one event, unless capturing is switched off. Never blocks.</summary>
    public bool TryEnqueue(ErrorEvent errorEvent) => !IsSuppressed && _channel.Writer.TryWrite(errorEvent);

    /// <summary>Takes up to <paramref name="max"/> queued events, oldest first.</summary>
    public List<ErrorEvent> Drain(int max)
    {
        var events = new List<ErrorEvent>();
        while (events.Count < max && _channel.Reader.TryRead(out var next))
        {
            events.Add(next);
        }

        return events;
    }

    private sealed class Restore(bool previous) : IDisposable
    {
        public void Dispose() => Suppressed.Value = previous;
    }
}
