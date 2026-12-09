namespace Blog.Domain;

/// <summary>The levels of an <see cref="ErrorEvent"/>, as stored (lowercase).</summary>
public static class ErrorLevels
{
    public const string Warning = "warning";
    public const string Error = "error";
    public const string Critical = "critical";
}

/// <summary>
/// A warning or an error the API logged, kept where the system screen can read it: the log files stay the full record,
/// this table is the short, recent part of it. Bounded (30 days, 5 000 rows): a background job prunes it. Messages and
/// exception texts are cut to a fixed length and have anything sensitive masked before they land here. Dates are UTC.
/// </summary>
public sealed class ErrorEvent
{
    public const int MaxLevelLength = 10;
    public const int MaxSourceLength = 200;
    public const int MaxMessageLength = 2_000;
    public const int MaxExceptionLength = 4_000;
    public const int MaxRequestPathLength = 300;

    // Constructor for EF Core.
    private ErrorEvent() => Level = Message = string.Empty;

    public Guid Id { get; private set; }

    public DateTime AtUtc { get; private set; }

    /// <summary>One of <see cref="ErrorLevels"/>.</summary>
    public string Level { get; private set; }

    /// <summary>The logger category, such as <c>Blog.Api.Endpoints.AuthEndpoints</c>.</summary>
    public string? Source { get; private set; }

    public string Message { get; private set; }

    /// <summary>The exception's type, message and stack. Null when there was none.</summary>
    public string? Exception { get; private set; }

    /// <summary>The request path it happened on, when it happened inside a request.</summary>
    public string? RequestPath { get; private set; }

    /// <summary>A new event. The texts must already be masked; they are cut to their columns here.</summary>
    public static ErrorEvent Create(
        DateTime atUtc, string level, string? source, string message, string? exception, string? requestPath) => new()
        {
            Id = Guid.CreateVersion7(),
            AtUtc = atUtc,
            Level = Cut(level, MaxLevelLength)!,
            Source = Cut(source, MaxSourceLength),
            Message = Cut(message, MaxMessageLength)!,
            Exception = Cut(exception, MaxExceptionLength),
            RequestPath = Cut(requestPath, MaxRequestPathLength),
        };

    private static string? Cut(string? value, int max) => value is null || value.Length <= max ? value : value[..max];
}
