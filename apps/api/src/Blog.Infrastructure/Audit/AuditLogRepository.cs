using Microsoft.EntityFrameworkCore;
using Blog.Application.Abstractions;
using Blog.Application.Audit;
using Blog.Domain;
using Blog.Infrastructure.Persistence;

namespace Blog.Infrastructure.Audit;

internal sealed class AuditLogRepository(BlogDbContext db) : IAuditLogRepository
{
    public async Task<(IReadOnlyList<AuditEntry> Items, int Total)> SearchAsync(
        AuditFilter filter, int skip, int take, CancellationToken cancellationToken)
    {
        var query = db.AuditEntries.AsNoTracking();

        if (filter.Action is { } action)
        {
            // "works." is a group, anything else is one exact action.
            query = action.EndsWith('.')
                ? query.Where(entry => entry.Action.StartsWith(action))
                : query.Where(entry => entry.Action == action);
        }

        if (filter.Outcome is { } outcome)
        {
            query = query.Where(entry => entry.Outcome == outcome);
        }

        if (filter.FromUtc is { } from)
        {
            query = query.Where(entry => entry.AtUtc >= from);
        }

        if (filter.BeforeUtc is { } before)
        {
            query = query.Where(entry => entry.AtUtc < before);
        }

        var total = await query.CountAsync(cancellationToken);

        // Newest first; the id (a version 7 guid, it grows with time) settles two lines of the same instant.
        var items = await query
            .OrderByDescending(entry => entry.AtUtc)
            .ThenByDescending(entry => entry.Id)
            .Skip(skip)
            .Take(take)
            .ToListAsync(cancellationToken);
        return (items, total);
    }
}
