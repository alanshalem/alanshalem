using System.Globalization;
using Blog.Application.Abstractions;
using Blog.Domain;

namespace Blog.Application.Audit;

/// <summary>What the viewer asks for, as the query string brings it (nothing checked yet).</summary>
/// <param name="Action">An exact action key, or a group with its trailing dot (<c>posts.</c>).</param>
/// <param name="Outcome"><c>succeeded</c>, <c>rejected</c> or <c>failed</c>.</param>
/// <param name="From">First day, <c>yyyy-MM-dd</c> (UTC), included.</param>
/// <param name="To">Last day, <c>yyyy-MM-dd</c> (UTC), included.</param>
public sealed record AuditQuery(string? Action, string? Outcome, string? From, string? To, int? Page, int? PageSize);

/// <summary>The viewer's filters, checked. <paramref name="BeforeUtc"/> is exclusive (the day after <c>To</c>).</summary>
public sealed record AuditFilter(string? Action, AuditOutcome? Outcome, DateTime? FromUtc, DateTime? BeforeUtc);

public sealed record AuditEntryDto(
    Guid Id, DateTime AtUtc, string? Actor, string Action, string? Target, AuditOutcome Outcome, string? IpAddress, string? Details);

/// <summary>The audit log's viewer: newest first, filtered by action, outcome and days.</summary>
public sealed class AuditLogService(IAuditLogRepository log)
{
    /// <exception cref="DomainException">If a filter or the paging is invalid.</exception>
    public async Task<ListPage<AuditEntryDto>> SearchAsync(AuditQuery query, CancellationToken cancellationToken)
    {
        var paging = Paging.Of(query.Page, query.PageSize);
        var filter = FilterOf(query);

        var (items, total) = await log.SearchAsync(filter, paging.Skip, paging.Size, cancellationToken);
        return paging.With<AuditEntryDto>([.. items.Select(ToDto)], total);
    }

    private static AuditFilter FilterOf(AuditQuery query)
    {
        AuditOutcome? outcome = null;
        if (query.Outcome is not null)
        {
            outcome = Enum.TryParse<AuditOutcome>(query.Outcome, ignoreCase: true, out var parsed) && !int.TryParse(query.Outcome, out _)
                ? parsed
                : throw new DomainException(MessageKeys.AuditInvalidOutcome);
        }

        var from = Day(query.From);
        var to = Day(query.To);
        if (from is not null && to is not null && from > to)
        {
            throw new DomainException(MessageKeys.AuditInvalidDate);
        }

        var action = string.IsNullOrWhiteSpace(query.Action) ? null : query.Action.Trim();
        if (action is { Length: > AuditEntry.MaxActionLength })
        {
            throw new DomainException(MessageKeys.AuditInvalidAction);
        }

        return new AuditFilter(
            action,
            outcome,
            from?.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc),
            to?.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc));
    }

    private static DateOnly? Day(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        return DateOnly.TryParseExact(text.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var day)
            ? SupportedDays.Check(day, MessageKeys.AuditInvalidDate)
            : throw new DomainException(MessageKeys.AuditInvalidDate);
    }

    private static AuditEntryDto ToDto(AuditEntry entry) =>
        new(entry.Id, entry.AtUtc, entry.Actor, entry.Action, entry.Target, entry.Outcome, entry.IpAddress, entry.Details);
}
