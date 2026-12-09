using Blog.Application.Reads;

namespace Blog.Tests;

/// <summary>The rules of the read counter, without HTTP.</summary>
public sealed class ReadsUnitTests
{
    private static readonly DateTime Noon = new(2026, 12, 9, 12, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36", false)]
    [InlineData("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1", false)]
    [InlineData("Mozilla/5.0 (compatible; Googlebot/2.1)", true)]
    [InlineData("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0)", true)]
    [InlineData("Slackbot-LinkExpanding 1.0", true)]
    [InlineData("python-requests/2.32", true)]
    [InlineData("Lighthouse", true)]
    [InlineData("", true)]
    [InlineData(null, true)]
    public void BotFilter_tells_machines_from_browsers(string? userAgent, bool bot) =>
        Assert.Equal(bot, BotFilter.IsBot(userAgent));

    [Fact]
    public void BotFilter_treats_an_absurdly_long_agent_as_a_machine() =>
        Assert.True(BotFilter.IsBot("Mozilla/5.0 " + new string('a', 600)));

    [Fact]
    public void The_deduplicator_counts_a_visitor_once_per_post_per_day_and_forgets_at_midnight()
    {
        var clock = new MutableClock(Noon);
        var deduplicator = new ReadDeduplicator(clock);
        var post = Guid.CreateVersion7();
        var other = Guid.CreateVersion7();

        Assert.True(deduplicator.IsFirstToday("ip-1\nagent", post));
        Assert.False(deduplicator.IsFirstToday("ip-1\nagent", post));
        Assert.True(deduplicator.IsFirstToday("ip-1\nagent", other));
        Assert.True(deduplicator.IsFirstToday("ip-2\nagent", post));

        clock.UtcNow = Noon.AddDays(1).Date;
        Assert.True(deduplicator.IsFirstToday("ip-1\nagent", post));
    }

    [Fact]
    public void The_deduplicator_stops_counting_new_visitors_when_the_days_memory_is_full_instead_of_growing()
    {
        var deduplicator = new ReadDeduplicator(new MutableClock(Noon));
        var post = Guid.CreateVersion7();
        for (var n = 0; n < ReadDeduplicator.MaxHashes; n++)
        {
            Assert.True(deduplicator.IsFirstToday($"visitor-{n}", post));
        }

        Assert.False(deduplicator.IsFirstToday("one-more", post));
    }

    [Fact]
    public void The_deduplicator_keeps_no_visitor_text_anywhere()
    {
        var deduplicator = new ReadDeduplicator(new MutableClock(Noon));
        deduplicator.IsFirstToday("203.0.113.5\nMozilla/5.0", Guid.CreateVersion7());

        var fields = typeof(ReadDeduplicator).GetFields(System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
        var seen = (HashSet<string>)fields.Single(field => field.FieldType == typeof(HashSet<string>)).GetValue(deduplicator)!;

        var hash = Assert.Single(seen);
        Assert.DoesNotContain("203.0.113.5", hash, StringComparison.Ordinal);
        Assert.Equal(64, hash.Length);
    }
}
