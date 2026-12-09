using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Blog.Application.Abstractions;
using Blog.Application.Audit;
using Blog.Application.Publish;
using Blog.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Blog.Tests.Http;

/// <summary>
/// Whether the site was updated after a save and why not, and "publish again": admin only, audited, rate limited, and
/// honest when the builder does not answer. A factory of its own: it drives the builder double and counts requests.
/// </summary>
public sealed class PublishHttpTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private static readonly DateTime Finished = new(2026, 12, 9, 11, 59, 0, DateTimeKind.Utc);

    private static BuilderBuild Build(bool ok, string detail, int minutesAgo = 0) =>
        new(Finished.AddMinutes(-minutesAgo - 1), Finished.AddMinutes(-minutesAgo), ok, 61_000, ok ? "20261209115900" : null, detail);

    [Fact]
    public async Task The_status_says_published_with_the_history_newest_first()
    {
        api.BuilderStatus.Report = new BuilderReport("20261209115900", "v1", false, [Build(true, "20261209115900 in 61.0 s"), Build(false, "astro build ended", 30)]);
        var admin = await api.AdminClientAsync();

        var status = await admin.GetFromJsonAsync<JsonElement>("/api/admin/publish");

        Assert.Equal("published", status.GetProperty("state").GetString());
        Assert.True(status.GetProperty("builderReachable").GetBoolean());
        var history = status.GetProperty("history");
        Assert.Equal(2, history.GetArrayLength());
        Assert.Equal("2026-12-09T11:59:00Z", history[0].GetProperty("finishedAtUtc").GetString());
        Assert.False(history[1].GetProperty("ok").GetBoolean());
    }

    [Fact]
    public async Task A_failed_build_says_why_with_nothing_sensitive_in_it()
    {
        var sensitive = new string('x', 16);
        api.BuilderStatus.Report = new BuilderReport("20261209100000", "v1", false, [Build(false, "astro build ended with exit code 1:\nBUILDER_TOKEN=" + sensitive + " could not read /api/internal/posts")]);
        var admin = await api.AdminClientAsync();

        var status = await admin.GetFromJsonAsync<JsonElement>("/api/admin/publish");

        Assert.Equal("failed", status.GetProperty("state").GetString());
        var detail = status.GetProperty("history")[0].GetProperty("detail").GetString();
        Assert.Contains("could not read /api/internal/posts", detail, StringComparison.Ordinal);
        Assert.DoesNotContain(sensitive, detail, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_builder_that_cannot_be_reached_is_a_200_that_says_so()
    {
        api.BuilderStatus.Report = null;
        var admin = await api.AdminClientAsync();

        var status = await admin.GetFromJsonAsync<JsonElement>("/api/admin/publish");

        Assert.False(status.GetProperty("builderReachable").GetBoolean());
        Assert.Equal("unknown", status.GetProperty("state").GetString());
    }

    [Fact]
    public async Task Publish_again_asks_for_one_rebuild_is_202_and_leaves_an_audit_line()
    {
        api.BuilderStatus.Report = new BuilderReport("a", "v1", false, [Build(true, "ok")]);
        var admin = await api.AdminClientAsync();
        var before = api.Build.Requests;

        using var response = await admin.SendAsync(ApiFactory.Mutation(HttpMethod.Post, "/api/admin/publish"));

        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);
        Assert.Equal(before + 1, api.Build.Requests);
        await using var scope = api.Services.CreateAsyncScope();
        var line = await scope.ServiceProvider.GetRequiredService<BlogDbContext>().AuditEntries.AsNoTracking()
            .Where(entry => entry.Action == AuditActions.PublishRequest).OrderByDescending(entry => entry.AtUtc).FirstAsync();
        Assert.Equal(AuditActors.Admin, line.Actor);
    }

    [Fact]
    public async Task Publish_again_is_a_503_problem_in_the_request_language_when_the_builder_refuses()
    {
        var log = api.Services.GetRequiredService<IBuildRequestLog>();
        api.Build.OnRequest = () => log.Record(new BuildRequest(DateTime.UtcNow, false, "The builder answered 500."));
        try
        {
            var admin = await api.AdminClientAsync();
            using var request = ApiFactory.Mutation(HttpMethod.Post, "/api/admin/publish");
            request.Headers.Add("Accept-Language", "en");

            using var response = await admin.SendAsync(request);

            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
            var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal("publish.builderUnavailable", problem.GetProperty("code").GetString());
            Assert.Contains("retried", problem.GetProperty("detail").GetString(), StringComparison.Ordinal);
        }
        finally
        {
            api.Build.OnRequest = null;
        }
    }

    [Fact]
    public async Task Publish_again_without_a_session_or_the_csrf_header_is_refused_and_asks_nothing()
    {
        var admin = await api.AdminClientAsync();
        var before = api.Build.Requests;

        using var anonymousClient = api.CreateHttpsClient();
        using var anonymous = await anonymousClient.SendAsync(ApiFactory.Mutation(HttpMethod.Post, "/api/admin/publish"));
        using var noHeader = await admin.PostAsync("/api/admin/publish", null);

        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, noHeader.StatusCode);
        Assert.Equal(before, api.Build.Requests);
    }
}

/// <summary>"Publicar de nuevo" costs a build: six requests a minute, then a 429 problem; reading the status is not limited.</summary>
public sealed class PublishRateLimitHttpTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task The_seventh_publish_request_in_a_minute_is_a_429_and_asks_for_no_more_builds()
    {
        var admin = await api.AdminClientAsync();
        var before = api.Build.Requests;

        var statuses = new List<HttpStatusCode>();
        for (var n = 0; n < 7; n++)
        {
            using var response = await admin.SendAsync(ApiFactory.Mutation(HttpMethod.Post, "/api/admin/publish"));
            statuses.Add(response.StatusCode);
        }

        Assert.Equal(Enumerable.Repeat(HttpStatusCode.Accepted, 6).Append(HttpStatusCode.TooManyRequests), statuses);
        Assert.Equal(before + 6, api.Build.Requests);
        using var read = await admin.GetAsync("/api/admin/publish");
        Assert.Equal(HttpStatusCode.OK, read.StatusCode);
    }
}
