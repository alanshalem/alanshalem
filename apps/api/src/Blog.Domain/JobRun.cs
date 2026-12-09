namespace Blog.Domain;

/// <summary>
/// The last run of one background job (table <c>job_run</c>, one row per job, overwritten on every run): when it ran,
/// whether it worked, how long it took and what it did. The system screen reads it, so a job that stopped or keeps
/// failing is visible without opening the server's logs. Dates are UTC.
/// </summary>
public sealed class JobRun
{
    public const int MaxNameLength = 64;
    public const int MaxMessageLength = 512;

    // Constructor for EF Core.
    private JobRun() => Name = string.Empty;

    public string Name { get; private set; }

    public DateTime LastRunAtUtc { get; private set; }

    public bool Succeeded { get; private set; }

    public int DurationMs { get; private set; }

    public string? Message { get; private set; }

    /// <summary>A message that fits its column.</summary>
    public static string? Truncate(string? message) => message is { Length: > MaxMessageLength } ? message[..MaxMessageLength] : message;
}
