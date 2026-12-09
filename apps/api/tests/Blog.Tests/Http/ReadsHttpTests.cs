using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Blog.Infrastructure.Persistence;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Blog.Tests.Http;

/// <summary>
/// The read counter through the real API: a visitor counts once a day per post, bots, Do Not Track, cross-site requests,
/// drafts and unknown posts are not counted, the beacon sets no cookie and always answers 204, and the admin report shows
/// the numbers. A factory of its own: it counts reads.
/// </summary>
public sealed class ReadsHttpTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private const string Browser = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

    private static int _visitor;

    private static string NewVisitorIp() => $"198.51.100.{Interlocked.Increment(ref _visitor)}";

    private static async Task<(Guid Id, string Slug)> PublishedPostAsync(HttpClient admin, string slug, string lang = "es", bool publish = true)
    {
        using var created = await admin.SendAsync(ApiFactory.Mutation(
            HttpMethod.Post, "/api/admin/posts", ApiFactory.JsonContent(new { title = "Reads " + slug, slug, summary = "s", body = "body", tags = Array.Empty<string>(), lang })));
        created.EnsureSuccessStatusCode();
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        if (publish)
        {
            using var published = await admin.SendAsync(ApiFactory.Mutation(HttpMethod.Post, $"/api/admin/posts/{id}/publish"));
            published.EnsureSuccessStatusCode();
        }

        return (id, slug);
    }

    private async Task<HttpResponseMessage> BeaconAsync(string lang, string slug, string? ip = null, string? userAgent = Browser, params (string Name, string Value)[] headers)
    {
        using var client = api.CreateHttpsClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/reads") { Content = ApiFactory.JsonContent(new { lang, slug }) };
        request.Headers.Add(ApiFactory.RemoteIpHeader, ip ?? NewVisitorIp());
        if (userAgent is not null)
        {
            request.Headers.TryAddWithoutValidation("User-Agent", userAgent);
        }

        foreach (var (name, value) in headers)
        {
            request.Headers.Add(name, value);
        }

        return await client.SendAsync(request);
    }

    private async Task<int> TotalReadsAsync(Guid postId)
    {
        await using var scope = api.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<BlogDbContext>().PostReads.AsNoTracking()
            .Where(read => read.PostId == postId).SumAsync(read => read.Reads);
    }

    [Fact]
    public async Task A_read_is_counted_without_a_cookie_and_answers_204_without_the_csrf_header()
    {
        var (id, slug) = await PublishedPostAsync(await api.AdminClientAsync(), "counted");

        using var response = await BeaconAsync("es", slug);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.False(response.Headers.Contains("Set-Cookie"));
        Assert.Equal(1, await TotalReadsAsync(id));
    }

    [Fact]
    public async Task The_same_visitor_counts_once_a_day_per_post_and_another_visitor_counts_again()
    {
        var (id, slug) = await PublishedPostAsync(await api.AdminClientAsync(), "once-a-day");
        var ip = NewVisitorIp();

        using var first = await BeaconAsync("es", slug, ip);
        using var again = await BeaconAsync("es", slug, ip);
        using var other = await BeaconAsync("es", slug);

        Assert.All([first, again, other], response => Assert.Equal(HttpStatusCode.NoContent, response.StatusCode));
        Assert.Equal(2, await TotalReadsAsync(id));
    }

    [Theory]
    [InlineData("Googlebot/2.1 (+http://www.google.com/bot.html)")]
    [InlineData("curl/8.5.0")]
    [InlineData("Mozilla/5.0 HeadlessChrome/130.0")]
    [InlineData("")]
    public async Task A_bot_is_not_counted_and_is_not_told(string userAgent)
    {
        var (id, slug) = await PublishedPostAsync(await api.AdminClientAsync(), "bots-" + Math.Abs(userAgent.GetHashCode()));

        using var response = await BeaconAsync("es", slug, userAgent: userAgent);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(0, await TotalReadsAsync(id));
    }

    [Theory]
    [InlineData("DNT", "1")]
    [InlineData("Sec-GPC", "1")]
    [InlineData("Sec-Fetch-Site", "cross-site")]
    [InlineData("Sec-Fetch-Site", "same-site")]
    public async Task A_visitor_who_opted_out_or_a_cross_site_request_is_not_counted(string header, string value)
    {
        var (id, slug) = await PublishedPostAsync(await api.AdminClientAsync(), $"optout-{header.ToLowerInvariant()}-{value}");

        using var response = await BeaconAsync("es", slug, headers: (header, value));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(0, await TotalReadsAsync(id));
    }

    [Fact]
    public async Task A_same_origin_browser_request_is_counted()
    {
        var (id, slug) = await PublishedPostAsync(await api.AdminClientAsync(), "same-origin");

        using var response = await BeaconAsync("es", slug, headers: ("Sec-Fetch-Site", "same-origin"));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(1, await TotalReadsAsync(id));
    }

    [Fact]
    public async Task A_draft_an_unknown_post_a_wrong_language_and_a_bad_body_are_not_counted_and_all_answer_204()
    {
        var admin = await api.AdminClientAsync();
        var (draftId, draftSlug) = await PublishedPostAsync(admin, "still-a-draft", publish: false);
        var (id, slug) = await PublishedPostAsync(admin, "english-only", lang: "en");

        using var draft = await BeaconAsync("es", draftSlug);
        using var unknown = await BeaconAsync("es", "does-not-exist");
        using var wrongLanguage = await BeaconAsync("es", slug);
        using var badLanguage = await BeaconAsync("fr", slug);
        using var badSlug = await BeaconAsync("en", "../../etc/passwd");

        Assert.All([draft, unknown, wrongLanguage, badLanguage, badSlug], response => Assert.Equal(HttpStatusCode.NoContent, response.StatusCode));
        Assert.Equal(0, await TotalReadsAsync(draftId));
        Assert.Equal(0, await TotalReadsAsync(id));
    }

    [Fact]
    public async Task The_beacon_is_rate_limited_per_ip()
    {
        var ip = NewVisitorIp();
        var statuses = new List<HttpStatusCode>();
        for (var n = 0; n < 31; n++)
        {
            using var response = await BeaconAsync("es", "anything", ip);
            statuses.Add(response.StatusCode);
        }

        Assert.Equal(Enumerable.Repeat(HttpStatusCode.NoContent, 30).Append(HttpStatusCode.TooManyRequests), statuses);
    }

    [Fact]
    public async Task The_report_groups_by_post_and_language_and_needs_a_session()
    {
        var admin = await api.AdminClientAsync();
        var (_, spanish) = await PublishedPostAsync(admin, "report-es");
        var (_, english) = await PublishedPostAsync(admin, "report-en", lang: "en");
        (await BeaconAsync("es", spanish)).Dispose();
        (await BeaconAsync("es", spanish)).Dispose();
        (await BeaconAsync("en", english)).Dispose();

        var report = await admin.GetFromJsonAsync<JsonElement>("/api/admin/reads?days=7");

        Assert.Equal(7, report.GetProperty("perDay").GetArrayLength());
        var posts = report.GetProperty("posts").EnumerateArray().ToDictionary(post => post.GetProperty("slug").GetString()!);
        Assert.Equal(2, posts["report-es"].GetProperty("reads").GetInt32());
        Assert.Equal("es", posts["report-es"].GetProperty("lang").GetString());
        Assert.Equal(1, posts["report-en"].GetProperty("reads").GetInt32());
        Assert.True(report.GetProperty("byLanguage").EnumerateArray().First(item => item.GetProperty("lang").GetString() == "en").GetProperty("reads").GetInt32() >= 1);
        Assert.Equal(report.GetProperty("byLanguage").EnumerateArray().Sum(item => item.GetProperty("reads").GetInt32()), report.GetProperty("total").GetInt32());

        using var anonymousClient = api.CreateHttpsClient();
        using var anonymous = await anonymousClient.GetAsync("/api/admin/reads");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
    }

    [Theory]
    [InlineData("days=0")]
    [InlineData("days=366")]
    [InlineData("days=-5")]
    public async Task An_invalid_period_is_a_400_with_its_code(string query)
    {
        var admin = await api.AdminClientAsync();

        using var response = await admin.GetAsync($"/api/admin/reads?{query}");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("reads.invalidRange", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Deleting_a_post_deletes_its_counts()
    {
        var admin = await api.AdminClientAsync();
        var (id, slug) = await PublishedPostAsync(admin, "deleted-with-counts");
        (await BeaconAsync("es", slug)).Dispose();
        Assert.Equal(1, await TotalReadsAsync(id));

        using var deleted = await admin.SendAsync(ApiFactory.Mutation(HttpMethod.Delete, $"/api/admin/posts/{id}"));

        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Equal(0, await TotalReadsAsync(id));
    }

    private async Task<HttpResponseMessage> RawBeaconAsync(HttpContent? content, string? ip = null, params (string Name, string Value)[] headers)
    {
        using var client = api.CreateHttpsClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/reads") { Content = content };
        request.Headers.Add(ApiFactory.RemoteIpHeader, ip ?? NewVisitorIp());
        request.Headers.TryAddWithoutValidation("User-Agent", Browser);
        foreach (var (name, value) in headers)
        {
            request.Headers.Add(name, value);
        }

        return await client.SendAsync(request);
    }

    private static StringContent Body(string text, string contentType = "application/json") => new(text, System.Text.Encoding.UTF8, contentType);

    [Theory]
    [InlineData("{ not json")]
    [InlineData("[]")]
    [InlineData("[{\"lang\":\"es\",\"slug\":\"x\"}]")]
    [InlineData("null")]
    [InlineData("42")]
    [InlineData("\"text\"")]
    [InlineData("{\"lang\":1,\"slug\":{}}")]
    [InlineData("{\"lang\":[\"es\"],\"slug\":null}")]
    [InlineData("{\"a\":{\"b\":{\"c\":{\"d\":{\"e\":{\"f\":{\"g\":1}}}}}}}")]
    [InlineData("")]
    public async Task A_malformed_or_oddly_shaped_body_is_a_204_and_counts_nothing(string body)
    {
        using var response = await RawBeaconAsync(body.Length == 0 ? null : Body(body));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    [Fact]
    public async Task A_deeply_nested_body_is_a_204_and_does_not_exhaust_the_parser()
    {
        using var response = await RawBeaconAsync(Body(new string('[', 2000)));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    [Theory]
    [InlineData("text/plain")]
    [InlineData("application/x-www-form-urlencoded")]
    public async Task The_content_type_does_not_matter_so_a_beacon_sent_as_text_is_counted_and_never_a_415(string contentType)
    {
        var (id, slug) = await PublishedPostAsync(await api.AdminClientAsync(), "ct-" + contentType.Replace('/', '-'));

        using var response = await RawBeaconAsync(Body($"{{\"lang\":\"es\",\"slug\":\"{slug}\"}}", contentType));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(1, await TotalReadsAsync(id));
    }

    [Fact]
    public void The_beacon_endpoint_limits_its_body_to_about_a_kilobyte()
    {
        var endpoint = api.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>().Single(candidate => candidate.RoutePattern.RawText == "/api/reads");

        var limit = Assert.Single(endpoint.Metadata.GetOrderedMetadata<IRequestSizeLimitMetadata>());
        Assert.InRange(limit.MaxRequestBodySize ?? long.MaxValue, 256, 2048);
    }

    [Fact]
    public async Task A_body_over_the_limit_is_refused_or_ignored_and_counts_nothing()
    {
        var (id, slug) = await PublishedPostAsync(await api.AdminClientAsync(), "too-big");
        var padding = new string('a', 5000);

        using var response = await RawBeaconAsync(Body($"{{\"lang\":\"es\",\"slug\":\"{slug}\",\"x\":\"{padding}\"}}"));

        Assert.True(response.StatusCode is HttpStatusCode.NoContent or HttpStatusCode.RequestEntityTooLarge, response.StatusCode.ToString());
        Assert.Equal(0, await TotalReadsAsync(id));
    }

    [Fact]
    public async Task An_Origin_that_is_not_the_sites_is_not_counted_and_the_sites_own_is()
    {
        var admin = await api.AdminClientAsync();
        var (foreignId, foreign) = await PublishedPostAsync(admin, "origin-foreign");
        var (ownId, own) = await PublishedPostAsync(admin, "origin-own");

        using var other = await RawBeaconAsync(Body($"{{\"lang\":\"es\",\"slug\":\"{foreign}\"}}"), headers: ("Origin", "https://evil.example"));
        using var same = await RawBeaconAsync(Body($"{{\"lang\":\"es\",\"slug\":\"{own}\"}}"), headers: ("Origin", "https://localhost"));

        Assert.Equal(HttpStatusCode.NoContent, other.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, same.StatusCode);
        Assert.Equal(0, await TotalReadsAsync(foreignId));
        Assert.Equal(1, await TotalReadsAsync(ownId));
    }

    [Fact]
    public async Task Two_addresses_of_one_IPv6_prefix_are_one_visitor_for_the_day()
    {
        var (id, slug) = await PublishedPostAsync(await api.AdminClientAsync(), "ipv6-dedup");

        using var first = await BeaconAsync("es", slug, "2001:db8:aa:1::1");
        using var second = await BeaconAsync("es", slug, "2001:db8:aa:1:ffff::9");
        using var elsewhere = await BeaconAsync("es", slug, "2001:db8:aa:2::1");

        Assert.Equal(2, await TotalReadsAsync(id));
    }

    [Fact]
    public async Task The_rate_limit_is_per_IPv6_prefix_so_changing_the_low_bits_does_not_escape_it()
    {
        var statuses = new List<HttpStatusCode>();
        for (var n = 0; n < 31; n++)
        {
            using var response = await BeaconAsync("es", "anything", $"2001:db8:bb:1::{n + 1:x}");
            statuses.Add(response.StatusCode);
        }

        Assert.Equal(Enumerable.Repeat(HttpStatusCode.NoContent, 30).Append(HttpStatusCode.TooManyRequests), statuses);
        using var otherPrefix = await BeaconAsync("es", "anything", "2001:db8:bb:2::1");
        Assert.Equal(HttpStatusCode.NoContent, otherPrefix.StatusCode);
    }

    [Fact]
    public async Task A_broken_database_is_still_a_204_and_the_error_is_logged()
    {
        await using var broken = new ApiFactory();
        using var client = broken.CreateHttpsClient();
        using (var warm = await client.GetAsync("/api/health/ready"))
        {
            Assert.Equal(HttpStatusCode.OK, warm.StatusCode);
        }

        await broken.BreakDatabaseAsync();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/reads") { Content = Body("{\"lang\":\"es\",\"slug\":\"anything\"}") };
        request.Headers.TryAddWithoutValidation("User-Agent", Browser);
        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Contains(broken.Logs.Entries, entry => entry.Level == Microsoft.Extensions.Logging.LogLevel.Error && entry.Category.Contains("Reads", StringComparison.Ordinal));
    }
}
