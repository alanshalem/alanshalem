using Blog.Domain;

namespace Blog.Application;

/// <summary>One page of a list and how many items the whole list has.</summary>
public sealed record ListPage<T>(IReadOnlyList<T> Items, int Total, int Page, int PageSize);

/// <summary>A validated page request. The rule lives here so every list pages the same way.</summary>
internal readonly record struct Paging(int Page, int Size)
{
    public const int DefaultPageSize = 20;
    public const int MaxPageSize = 100;

    /// <summary>How many items come before the page (capped: a huge page number is an empty page, not an overflow).</summary>
    public int Skip => (int)Math.Min((long)(Page - 1) * Size, int.MaxValue);

    /// <exception cref="DomainException">If the page or its size is out of range.</exception>
    public static Paging Of(int? page, int? pageSize) => new(
        InRange(page ?? 1, 1, int.MaxValue, "page"),
        InRange(pageSize ?? DefaultPageSize, 1, MaxPageSize, "pageSize"));

    public ListPage<T> With<T>(IReadOnlyList<T> items, int total) => new(items, total, Page, Size);

    private static int InRange(int value, int min, int max, string field) =>
        value >= min && value <= max
            ? value
            : throw new DomainException(MessageKeys.PagingOutOfRange, ("field", field), ("min", min), ("max", max));
}
