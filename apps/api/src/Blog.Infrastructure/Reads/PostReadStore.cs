using Blog.Application.Abstractions;
using Blog.Application.Reads;
using Blog.Domain;
using Blog.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Blog.Infrastructure.Reads;

/// <summary>The counter (one upsert per read) and the report's reader. Neither ever sees a visitor.</summary>
internal sealed class PostReadStore(BlogDbContext db) : IPostReadCounter, IPostReadRepository
{
    public async Task AddAsync(Guid postId, DateOnly day, CancellationToken cancellationToken)
    {
        var text = day.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        await db.Database.ExecuteSqlAsync(
            $"""
             INSERT INTO post_reads ("PostId", "Day", "Reads") VALUES ({postId}, {text}, 1)
             ON CONFLICT ("PostId", "Day") DO UPDATE SET "Reads" = "Reads" + 1
             """,
            cancellationToken);
    }

    public async Task<IReadOnlyList<PostReadDay>> ListAsync(DateOnly firstDay, DateOnly lastDay, CancellationToken cancellationToken) =>
        await (from read in db.PostReads.AsNoTracking()
               join post in db.Posts.AsNoTracking() on read.PostId equals post.Id
               where read.Day >= firstDay && read.Day <= lastDay
               select new PostReadDay(post.Id, post.Lang, post.Slug, post.Title, read.Day, read.Reads))
            .ToListAsync(cancellationToken);

    public async Task<Guid?> FindPublishedIdAsync(string lang, string slug, CancellationToken cancellationToken) =>
        await db.Posts.AsNoTracking()
            .Where(post => post.Lang == lang && post.Slug == slug && post.Status == PostStatus.Published)
            .Select(post => (Guid?)post.Id)
            .FirstOrDefaultAsync(cancellationToken);
}
