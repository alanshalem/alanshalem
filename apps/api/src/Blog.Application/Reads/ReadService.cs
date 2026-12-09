using Blog.Application.Abstractions;
using Blog.Domain;

namespace Blog.Application.Reads;

/// <summary>What the page's script sends: the language and slug of the post being read. Nothing else.</summary>
public sealed record ReadRequest(string? Lang, string? Slug);

/// <summary>What the server knows of the request itself, never stored: used to filter bots and to count a visitor once a day.</summary>
public sealed record ReadVisit(string? IpAddress, string? UserAgent);

/// <summary>
/// Records that a published post was read, without cookies or tracking. A visit is dropped silently (the beacon never
/// learns why, so it is no oracle for which posts exist) when it comes from a bot, names no published post, or is a
/// repeat of the same visitor and post today.
/// </summary>
public sealed class ReadService(IPostReadRepository posts, IPostReadCounter counter, ReadDeduplicator deduplicator, IClock clock)
{
    /// <returns>Whether a read was added.</returns>
    public async Task<bool> RecordAsync(ReadRequest request, ReadVisit visit, CancellationToken cancellationToken)
    {
        if (BotFilter.IsBot(visit.UserAgent) || !IsLanguage(request.Lang) || !IsSlug(request.Slug))
        {
            return false;
        }

        if (await posts.FindPublishedIdAsync(request.Lang!, request.Slug!, cancellationToken) is not { } postId)
        {
            return false;
        }

        if (!deduplicator.IsFirstToday($"{visit.IpAddress}\n{visit.UserAgent}", postId))
        {
            return false;
        }

        await counter.AddAsync(postId, DateOnly.FromDateTime(clock.UtcNow), cancellationToken);
        return true;
    }

    private static bool IsLanguage(string? lang) => lang is Language.Spanish or Language.English;

    private static bool IsSlug(string? slug) => Slug.IsValid(slug);
}
