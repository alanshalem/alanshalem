using System.Security.Cryptography;
using System.Text;
using Blog.Application.Abstractions;

namespace Blog.Application.Reads;

/// <summary>
/// Lets one visitor count once per post per day, without remembering the visitor. The visitor's address and browser are
/// mixed with a random salt that exists only in memory and is replaced every UTC midnight (and lost on every restart),
/// hashed, and the hash is kept only in memory until that same midnight. Nothing here is ever written to disk or to the
/// database: yesterday's hashes cannot be recomputed, even by whoever holds the process, because yesterday's salt is gone,
/// and a hash from today cannot be linked to the same visitor tomorrow. Bounded, so a flood cannot grow the memory: at the cap
/// a visitor already in the set is still recognised (a repeat is never counted twice), a new one is neither stored nor
/// counted until the set is emptied at midnight. There is no lockout beyond that day and none for the readers already known.
/// </summary>
public sealed class ReadDeduplicator(IClock clock)
{
    /// <summary>Hashes kept for the day. Past it, NEW visitors are not counted until midnight; known ones keep being recognised as repeats (a blog never gets near it).</summary>
    public const int MaxHashes = 100_000;

    private readonly object _gate = new();
    private readonly HashSet<string> _seen = new(StringComparer.Ordinal);
    private byte[] _salt = RandomNumberGenerator.GetBytes(32);
    private DateOnly _day = DateOnly.FromDateTime(clock.UtcNow);

    /// <returns>True the first time this visitor reads this post today; false for a repeat or when the day's memory is full.</returns>
    public bool IsFirstToday(string visitor, Guid postId)
    {
        var today = DateOnly.FromDateTime(clock.UtcNow);
        lock (_gate)
        {
            if (today != _day)
            {
                _day = today;
                _salt = RandomNumberGenerator.GetBytes(32);
                _seen.Clear();
            }

            var hash = Convert.ToHexString(SHA256.HashData([.. _salt, .. Encoding.UTF8.GetBytes($"{visitor}\n{postId:N}")]));

            // Known already: a repeat, never counted twice, full memory or not.
            if (_seen.Contains(hash))
            {
                return false;
            }

            // New, but the day's memory is full: not stored (the memory never grows) and not counted until midnight.
            if (_seen.Count >= MaxHashes)
            {
                return false;
            }

            return _seen.Add(hash);
        }
    }

    /// <summary>How many visitor-post hashes the day holds (for tests and the cap; never their content).</summary>
    public int Count
    {
        get
        {
            lock (_gate)
            {
                return _seen.Count;
            }
        }
    }
}
