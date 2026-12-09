using Blog.Application.Abstractions;
using Blog.Domain;

namespace Blog.Application.Reads;

/// <summary>The reads of one post on one day (what the counter stores: no visitor, only a number).</summary>
public sealed record PostReadDay(Guid PostId, string Lang, string Slug, string Title, DateOnly Day, int Reads);

public sealed record PostReadsDto(Guid PostId, string Lang, string Slug, string Title, int Reads);

public sealed record LanguageReadsDto(string Lang, int Reads);

/// <summary>One day of the chart: the reads of each language.</summary>
public sealed record DayReadsDto(DateOnly Day, int Es, int En);

public sealed record ReadsReportDto(
    DateOnly From, DateOnly To, int Days, int Total, IReadOnlyList<LanguageReadsDto> ByLanguage, IReadOnlyList<PostReadsDto> Posts, IReadOnlyList<DayReadsDto> PerDay);

/// <summary>Which posts are read and in which language: totals per post and per language over the last days, and the chart's per-day series.</summary>
public sealed class ReadsReportService(IPostReadRepository reads, IClock clock)
{
    public const int DefaultDays = 30;
    public const int MaxDays = 365;

    /// <exception cref="DomainException">If the range is not between 1 and <see cref="MaxDays"/> days.</exception>
    public async Task<ReadsReportDto> GetAsync(int? days, CancellationToken cancellationToken)
    {
        var count = days ?? DefaultDays;
        if (count is < 1 or > MaxDays)
        {
            throw new DomainException(MessageKeys.ReadsInvalidRange, ("max", MaxDays));
        }

        var to = DateOnly.FromDateTime(clock.UtcNow);
        var from = to.AddDays(1 - count);
        var rows = await reads.ListAsync(from, to, cancellationToken);

        var posts = rows
            .GroupBy(row => (row.PostId, row.Lang, row.Slug, row.Title))
            .Select(group => new PostReadsDto(group.Key.PostId, group.Key.Lang, group.Key.Slug, group.Key.Title, group.Sum(row => row.Reads)))
            .OrderByDescending(post => post.Reads)
            .ThenBy(post => post.Title, StringComparer.Ordinal)
            .ToList();

        var byLanguage = new[] { Language.Spanish, Language.English }
            .Select(lang => new LanguageReadsDto(lang, rows.Where(row => row.Lang == lang).Sum(row => row.Reads)))
            .ToList();

        var perDay = Enumerable.Range(0, count)
            .Select(offset => from.AddDays(offset))
            .Select(day => new DayReadsDto(
                day,
                rows.Where(row => row.Day == day && row.Lang == Language.Spanish).Sum(row => row.Reads),
                rows.Where(row => row.Day == day && row.Lang == Language.English).Sum(row => row.Reads)))
            .ToList();

        return new ReadsReportDto(from, to, count, byLanguage.Sum(item => item.Reads), byLanguage, posts, perDay);
    }
}
