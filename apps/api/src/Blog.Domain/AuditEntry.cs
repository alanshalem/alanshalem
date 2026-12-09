namespace Blog.Domain;

/// <summary>How an audited action ended.</summary>
public enum AuditOutcome
{
    /// <summary>It did what was asked (a 2xx answer, or a login that got in).</summary>
    Succeeded,

    /// <summary>The system refused it: invalid input, a missing record, a wrong password (a 4xx answer).</summary>
    Rejected,

    /// <summary>It broke halfway (a 5xx answer or an unhandled exception).</summary>
    Failed,
}

/// <summary>
/// One line of the audit log: who did what, to what, when, from where and how it ended. Written by every admin mutation,
/// in the same transaction as the change itself, and by every login attempt; append-only, nothing edits or deletes it.
/// <see cref="Details"/> is JSON that already went through the redactor: a password, a token or a cookie never reaches
/// this table. Dates are UTC.
/// </summary>
public sealed class AuditEntry
{
    public const int MaxActionLength = 80;
    public const int MaxActorLength = 40;
    public const int MaxTargetLength = 200;
    public const int MaxIpLength = 64;
    public const int MaxDetailsLength = 4_000;

    // Constructor for EF Core.
    private AuditEntry() => Action = string.Empty;

    public Guid Id { get; private set; }

    public DateTime AtUtc { get; private set; }

    /// <summary>Who did it: <c>admin</c> (the single admin account), or null for a failed login or the system itself.</summary>
    public string? Actor { get; private set; }

    /// <summary>A stable key such as <c>posts.update</c> or <c>auth.login.failed</c> (<c>AuditActions</c>).</summary>
    public string Action { get; private set; }

    /// <summary>What it was done to: an id. Null when it does not apply.</summary>
    public string? Target { get; private set; }

    public AuditOutcome Outcome { get; private set; }

    /// <summary>The client's IP, as the trusted proxy saw it.</summary>
    public string? IpAddress { get; private set; }

    /// <summary>Extra facts, as redacted JSON. Null when there are none.</summary>
    public string? Details { get; private set; }

    /// <summary>A new line. The texts are cut to their columns; the details must already be redacted.</summary>
    public static AuditEntry Create(
        DateTime atUtc, string? actor, string action, string? target, AuditOutcome outcome, string? ipAddress, string? details) => new()
        {
            Id = Guid.CreateVersion7(),
            AtUtc = atUtc,
            Actor = Cut(actor, MaxActorLength),
            Action = Cut(action, MaxActionLength)!,
            Target = Cut(target, MaxTargetLength),
            Outcome = outcome,
            IpAddress = Cut(ipAddress, MaxIpLength),
            Details = Cut(details, MaxDetailsLength),
        };

    private static string? Cut(string? value, int max) => value is null || value.Length <= max ? value : value[..max];
}
