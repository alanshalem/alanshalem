using System.IO.Compression;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using Blog.Application.Abstractions;
using Blog.Domain;

namespace Blog.Application.Exports;

/// <summary>The export ready to send: its file name and the zip.</summary>
public sealed record PostExport(string FileName, byte[] Content, int PostCount);

/// <summary>
/// The posts as Markdown, for the owner to keep or move elsewhere: a zip with one folder per language
/// (<c>es/&lt;slug&gt;.md</c>, <c>en/&lt;slug&gt;.md</c>), every file with a YAML front matter (title, slug, language,
/// status, dates, tags, cover, and the links to its translations as the paths of their files) followed by the body exactly
/// as written. Drafts and unpublished posts are included, with their status. Nothing else leaves: no media files, no
/// settings, no history.
/// </summary>
public sealed class PostExportService(IPostRepository posts, IClock clock)
{
    private static readonly JsonSerializerOptions Quoted = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    public async Task<PostExport> ExportAsync(CancellationToken cancellationToken)
    {
        var all = await posts.ListAllAsync(cancellationToken);
        var groups = all.ToLookup(post => post.TranslationGroupId);

        using var buffer = new MemoryStream();
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var post in all)
            {
                var entry = zip.CreateEntry(PathOf(post), CompressionLevel.Optimal);
                entry.LastWriteTime = new DateTimeOffset(post.UpdatedAtUtc, TimeSpan.Zero);
                using var writer = new StreamWriter(entry.Open(), new UTF8Encoding(false)) { NewLine = "\n" };
                writer.Write(Render(post, [.. groups[post.TranslationGroupId].Where(other => other.Id != post.Id).OrderBy(other => other.Lang, StringComparer.Ordinal)]));
            }
        }

        return new PostExport($"blog-posts-{clock.UtcNow:yyyy-MM-dd}.zip", buffer.ToArray(), all.Count);
    }

    /// <summary>Where a post's file goes in the zip. Slugs are validated (lowercase letters, digits, hyphens), so they are safe names.</summary>
    public static string PathOf(Post post) => $"{post.Lang}/{FileNameOf(post.Slug)}.md";

    // Names Windows will not create as files (with any extension): the zip must unpack there too.
    private static readonly HashSet<string> ReservedNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "con", "prn", "aux", "nul",
        "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
        "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    };

    /// <summary>The slug as a file name: a reserved Windows device name gets a trailing hyphen (<c>con-</c>; a slug never ends with one).</summary>
    public static string FileNameOf(string slug) => ReservedNames.Contains(slug) ? slug + "-" : slug;

    private static string Render(Post post, IReadOnlyList<Post> translations)
    {
        var text = new StringBuilder("---\n");
        text.Append("title: ").Append(Quote(post.Title)).Append('\n');
        text.Append("slug: ").Append(Quote(post.Slug)).Append('\n');
        text.Append("lang: ").Append(post.Lang).Append('\n');
        text.Append("status: ").Append(post.Status.ToString().ToLowerInvariant()).Append('\n');
        text.Append("summary: ").Append(Quote(post.Summary)).Append('\n');
        text.Append("created: ").Append(Quote(Iso(post.CreatedAtUtc))).Append('\n');
        text.Append("updated: ").Append(Quote(Iso(post.ContentUpdatedAtUtc))).Append('\n');
        if (post.PublishedAtUtc is { } published)
        {
            text.Append("published: ").Append(Quote(Iso(published))).Append('\n');
        }

        if (post.ScheduledAtUtc is { } scheduled)
        {
            text.Append("scheduled: ").Append(Quote(Iso(scheduled))).Append('\n');
        }

        text.Append("tags: [").Append(string.Join(", ", post.Tags.Select(Quote))).Append("]\n");
        if (post.CoverUrl is not null)
        {
            text.Append("cover: ").Append(Quote(post.CoverUrl)).Append('\n');
        }

        if (post.CoverAlt is not null)
        {
            text.Append("coverAlt: ").Append(Quote(post.CoverAlt)).Append('\n');
        }

        text.Append("translationGroup: ").Append(post.TranslationGroupId).Append('\n');
        if (translations.Count == 0)
        {
            text.Append("translations: []\n");
        }
        else
        {
            text.Append("translations:\n");
            foreach (var other in translations)
            {
                text.Append("  - lang: ").Append(other.Lang).Append('\n');
                text.Append("    slug: ").Append(Quote(other.Slug)).Append('\n');
                text.Append("    file: ").Append(Quote("../" + PathOf(other))).Append('\n');
                text.Append("    status: ").Append(other.Status.ToString().ToLowerInvariant()).Append('\n');
            }
        }

        text.Append("---\n\n").Append(post.Body.Replace("\r\n", "\n"));
        if (!post.Body.EndsWith('\n'))
        {
            text.Append('\n');
        }

        return text.ToString();
    }

    /// <summary>A YAML double-quoted scalar (JSON string syntax is a subset of it): any text, any character, one line.</summary>
    private static string Quote(string value) => JsonSerializer.Serialize(value, Quoted);

    private static string Iso(DateTime utc) => utc.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", System.Globalization.CultureInfo.InvariantCulture);
}
