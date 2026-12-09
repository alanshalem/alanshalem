using Microsoft.EntityFrameworkCore;
using Blog.Application.Abstractions;
using Blog.Domain;
using Blog.Infrastructure.Persistence;

namespace Blog.Infrastructure.Health;

internal sealed class ErrorEventRepository(BlogDbContext db) : IErrorEventRepository
{
    public async Task<IReadOnlyList<ErrorEvent>> RecentAsync(IReadOnlyCollection<string> levels, int take, CancellationToken cancellationToken) =>
        await db.ErrorEvents.AsNoTracking()
            .Where(item => levels.Contains(item.Level))
            .OrderByDescending(item => item.AtUtc)
            .ThenByDescending(item => item.Id)
            .Take(take)
            .ToListAsync(cancellationToken);

    public Task<int> CountSinceAsync(IReadOnlyCollection<string> levels, DateTime sinceUtc, CancellationToken cancellationToken) =>
        db.ErrorEvents.CountAsync(item => item.AtUtc >= sinceUtc && levels.Contains(item.Level), cancellationToken);
}

internal sealed class JobRunRepository(BlogDbContext db) : IJobRunRepository
{
    public async Task<IReadOnlyList<JobRun>> ListAsync(CancellationToken cancellationToken) =>
        await db.JobRuns.AsNoTracking().ToListAsync(cancellationToken);
}
