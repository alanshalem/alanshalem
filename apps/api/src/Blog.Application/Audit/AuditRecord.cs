using Blog.Domain;

namespace Blog.Application.Audit;

/// <summary>The one admin account's name in the log.</summary>
public static class AuditActors
{
    public const string Admin = "admin";
}

/// <summary>One action to write to the audit log, before it is redacted and stored.</summary>
public sealed class AuditRecord
{
    /// <summary>One of <see cref="AuditActions"/>.</summary>
    public required string Action { get; init; }

    /// <summary><see cref="AuditActors.Admin"/>, or null for a failed login or the system itself.</summary>
    public string? Actor { get; init; }

    /// <summary>What it was done to, when that applies.</summary>
    public string? Target { get; init; }

    public string? IpAddress { get; init; }

    /// <summary>Extra facts. Anything sensitive in here is masked before storing (<see cref="AuditRedactor"/>).</summary>
    public Dictionary<string, object?> Details { get; } = [];

    /// <summary>
    /// The line to store, with the sensitive values of its details masked. Details that do not fit their column are
    /// replaced by a marker: a cut JSON would not be JSON.
    /// </summary>
    public AuditEntry ToEntry(DateTime atUtc, AuditOutcome outcome)
    {
        var details = AuditRedactor.ToRedactedJson(Details);
        if (details is { Length: > AuditEntry.MaxDetailsLength })
        {
            details = """{"truncated":true}""";
        }

        return AuditEntry.Create(atUtc, Actor, Action, Target, outcome, IpAddress, details);
    }
}
