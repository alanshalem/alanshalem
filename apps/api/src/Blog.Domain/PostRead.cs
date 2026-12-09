namespace Blog.Domain;

/// <summary>
/// How many times a post was read on one UTC day. This is everything the blog keeps about readers: a number per post and
/// day, with no visitor, address, browser, referrer or time of day, so there is nothing to identify anyone with (the post's
/// language is the post's own). Deleted with the post.
/// </summary>
public sealed class PostRead
{
    // Constructor for EF Core.
    private PostRead()
    {
    }

    public Guid PostId { get; private set; }

    public DateOnly Day { get; private set; }

    public int Reads { get; private set; }
}
