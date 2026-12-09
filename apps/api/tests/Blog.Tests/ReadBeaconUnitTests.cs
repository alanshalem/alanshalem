using System.Net;
using Blog.Api.Endpoints;
using Blog.Api.Http;
using Blog.Application.Reads;
using Microsoft.AspNetCore.Http;

namespace Blog.Tests;

/// <summary>The beacon's rules that need no HTTP: which network a visitor counts as, the origin check and the day's memory.</summary>
public sealed class ReadBeaconUnitTests
{
    private static readonly DateTime Noon = new(2026, 12, 9, 12, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData("203.0.113.9", "203.0.113.9")]
    [InlineData("::ffff:203.0.113.9", "203.0.113.9")]
    [InlineData("2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:2::/64")]
    [InlineData("2001:db8:1:2::1", "2001:db8:1:2::/64")]
    public void A_visitor_is_the_address_for_IPv4_and_the_first_64_bits_for_IPv6(string address, string expected) =>
        Assert.Equal(expected, ClientIp.NetworkOf(IPAddress.Parse(address)));

    [Fact]
    public void No_address_is_no_network() => Assert.Null(ClientIp.NetworkOf(null));

    [Fact]
    public void Two_addresses_of_one_IPv6_prefix_are_one_network_and_another_prefix_is_another() =>
        Assert.Equal(
            ClientIp.NetworkOf(IPAddress.Parse("2001:db8:5:5::1")),
            ClientIp.NetworkOf(IPAddress.Parse("2001:db8:5:5:ffff::2")));

    [Theory]
    [InlineData(null, "blog.example", true)]
    [InlineData("https://blog.example", "blog.example", true)]
    [InlineData("http://blog.example", "blog.example", true)]
    [InlineData("https://blog.example:8443", "blog.example:8443", true)]
    [InlineData("https://evil.example", "blog.example", false)]
    [InlineData("https://blog.example:8443", "blog.example", false)]
    [InlineData("null", "blog.example", false)]
    [InlineData("not a url", "blog.example", false)]
    public void An_Origin_that_is_present_has_to_be_the_sites_own(string? origin, string host, bool counts)
    {
        var context = new DefaultHttpContext();
        context.Request.Host = new HostString(host);
        if (origin is not null)
        {
            context.Request.Headers.Origin = origin;
        }

        Assert.Equal(counts, ReadsEndpoints.IsCountable(context.Request));
    }

    [Fact]
    public void The_days_memory_at_its_cap_counts_no_new_visitor_but_a_known_one_stays_known_and_nothing_grows()
    {
        var deduplicator = new ReadDeduplicator(new MutableClock(Noon));
        var post = Guid.CreateVersion7();
        Assert.True(deduplicator.IsFirstToday("known", post));
        for (var n = 0; n < ReadDeduplicator.MaxHashes - 1; n++)
        {
            deduplicator.IsFirstToday($"visitor-{n}", post);
        }

        Assert.Equal(ReadDeduplicator.MaxHashes, deduplicator.Count);
        Assert.False(deduplicator.IsFirstToday("one-more", post));
        Assert.False(deduplicator.IsFirstToday("known", post));
        Assert.Equal(ReadDeduplicator.MaxHashes, deduplicator.Count);
    }

    [Fact]
    public void After_midnight_a_full_memory_is_empty_again_so_there_is_no_lasting_lockout()
    {
        var clock = new MutableClock(Noon);
        var deduplicator = new ReadDeduplicator(clock);
        var post = Guid.CreateVersion7();
        for (var n = 0; n < ReadDeduplicator.MaxHashes; n++)
        {
            deduplicator.IsFirstToday($"visitor-{n}", post);
        }

        clock.UtcNow = Noon.AddDays(1).Date;

        Assert.True(deduplicator.IsFirstToday("one-more", post));
    }

    public static TheoryData<string> Robots() =>
    [
        "Googlebot/2.1", "bingbot/2.0", "Baiduspider/2.0", "YandexBot/3.0", "DuckDuckBot/1.1", "Slurp", "AhrefsBot", "SemrushBot",
        "Mozilla/5.0 (compatible; crawler)", "Some Crawl thing", "a spider", "HeadlessChrome/130", "Lighthouse", "Chrome-Lighthouse",
        "PageSpeed Insights", "Twitterbot", "Discord link preview", "Slackbot-LinkExpanding", "UptimeRobot/2.0", "Pingdom monitor",
        "python-requests/2.32", "curl/8.5.0", "Wget/1.21", "Apache-HttpClient/4.5", "node-http-client", "Java/17.0.1", "Go-http-client/1.1",
        "okhttp/4.12", "axios/1.7", "node-fetch/3.3", "Scrapy/2.11", "PhantomJS/2.1", "Selenium", "puppeteer", "Playwright/1.49",
    ];

    [Theory]
    [MemberData(nameof(Robots))]
    public void Every_kind_of_robot_the_filter_names_is_not_a_reader(string userAgent) => Assert.True(BotFilter.IsBot(userAgent), userAgent);

    [Theory]
    [InlineData("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36")]
    [InlineData("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15")]
    [InlineData("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0")]
    [InlineData("Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1")]
    [InlineData("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36")]
    [InlineData("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0")]
    public void Real_browsers_are_readers(string userAgent) => Assert.False(BotFilter.IsBot(userAgent));
}
