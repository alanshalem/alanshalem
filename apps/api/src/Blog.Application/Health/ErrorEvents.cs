using Blog.Application.Audit;
using Blog.Domain;

namespace Blog.Application.Health;

/// <summary>Builds the rows of <c>error_event</c>: masked first, then cut to their columns.</summary>
public static class ErrorEvents
{
    public static ErrorEvent Create(DateTime at, string level, string? source, string message, string? exception, string? requestPath) =>
        ErrorEvent.Create(
            at.Kind == DateTimeKind.Utc ? at : at.ToUniversalTime(),
            level,
            source,
            AuditRedactor.RedactText(message ?? string.Empty),
            exception is null ? null : AuditRedactor.RedactText(exception),
            requestPath is null ? null : AuditRedactor.RedactText(requestPath));
}
