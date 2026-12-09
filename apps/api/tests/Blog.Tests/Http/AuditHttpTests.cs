using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Blog.Application.Audit;
using Blog.Domain;
using Blog.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Blog.Tests.Http;

/// <summary>
/// The audit log through the real API: every admin mutation leaves one line (who, what, to what, from where, how it
/// ended), in the same transaction as the change; reads, anonymous requests and typed passwords never do. A factory of
/// its own: these tests count lines.
/// </summary>
public sealed class AuditHttpTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private const string Client = "203.0.113.9";

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, HttpMethod method, string url, object? body = null, string? from = null)
    {
        using var request = ApiFactory.Mutation(method, url, body is null ? null : ApiFactory.JsonContent(body));
        if (from is not null)
        {
            request.Headers.Add(ApiFactory.RemoteIpHeader, from);
        }

        return await client.SendAsync(request);
    }

    private async Task<List<AuditEntry>> LinesAsync(string action)
    {
        await using var scope = api.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<BlogDbContext>().AuditEntries.AsNoTracking()
            .Where(entry => entry.Action == action).OrderBy(entry => entry.AtUtc).ToListAsync();
    }

    private static async Task<Guid> CreatePostAsync(HttpClient admin, string slug)
    {
        using var response = await SendAsync(admin, HttpMethod.Post, "/api/admin/posts", new { title = "Title " + slug, slug, summary = "s", body = "body", tags = new[] { "t" }, lang = "es" });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    [Fact]
    public async Task A_mutation_writes_one_line_with_who_what_to_what_and_from_where()
    {
        var admin = await api.AdminClientAsync();
        var id = await CreatePostAsync(admin, "audit-line");

        using var response = await SendAsync(admin, HttpMethod.Post, $"/api/admin/posts/{id}/publish", from: Client);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var line = Assert.Single(await LinesAsync(AuditActions.PostsPublish), entry => entry.Target == id.ToString());
        Assert.Equal(AuditActors.Admin, line.Actor);
        Assert.Equal(AuditOutcome.Succeeded, line.Outcome);
        Assert.Equal(Client, line.IpAddress);
        Assert.Equal(DateTimeKind.Utc, line.AtUtc.Kind);
        Assert.InRange(line.AtUtc, DateTime.UtcNow.AddMinutes(-1), DateTime.UtcNow.AddSeconds(5));
    }

    [Fact]
    public async Task A_rejected_mutation_is_recorded_as_rejected_with_its_status()
    {
        var admin = await api.AdminClientAsync();
        var before = (await LinesAsync(AuditActions.PostsCreate)).Count;

        using var response = await SendAsync(admin, HttpMethod.Post, "/api/admin/posts", new { title = "", slug = "x", body = "b", lang = "es" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var lines = await LinesAsync(AuditActions.PostsCreate);
        Assert.Equal(before + 1, lines.Count);
        Assert.Equal(AuditOutcome.Rejected, lines[^1].Outcome);
        Assert.Contains("\"status\":400", lines[^1].Details, StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_missing_record_is_a_rejected_line_with_the_id_it_was_asked_about()
    {
        var admin = await api.AdminClientAsync();
        var id = Guid.CreateVersion7();

        using var response = await SendAsync(admin, HttpMethod.Delete, $"/api/admin/posts/{id}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var line = Assert.Single(await LinesAsync(AuditActions.PostsDelete), entry => entry.Target == id.ToString());
        Assert.Equal(AuditOutcome.Rejected, line.Outcome);
    }

    [Fact]
    public async Task Reads_and_anonymous_requests_write_no_line()
    {
        var admin = await api.AdminClientAsync();
        await using var scope = api.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BlogDbContext>();
        var before = await db.AuditEntries.CountAsync();

        using var read = await admin.GetAsync("/api/admin/posts");
        using var anonymousClient = api.CreateHttpsClient();
        using var anonymous = await SendAsync(anonymousClient, HttpMethod.Post, "/api/admin/posts", new { title = "x" });

        Assert.Equal(HttpStatusCode.OK, read.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        Assert.Equal(before, await db.AuditEntries.CountAsync());
    }

    [Fact]
    public async Task A_failed_login_is_recorded_with_the_ip_and_never_what_was_typed()
    {
        using var client = api.CreateHttpsClient();
        const string typed = "hunter2-typed-value";

        using var response = await SendAsync(client, HttpMethod.Post, "/api/auth/login", new { password = typed }, from: "198.51.100.77");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        var line = Assert.Single(await LinesAsync(AuditActions.AuthLoginFailed), entry => entry.IpAddress == "198.51.100.77");
        Assert.Null(line.Actor);
        Assert.Equal(AuditOutcome.Rejected, line.Outcome);
        Assert.DoesNotContain(typed, line.Details ?? string.Empty, StringComparison.Ordinal);
    }

    [Fact]
    public async Task The_viewer_filters_by_group_outcome_and_day_and_pages()
    {
        var admin = await api.AdminClientAsync();
        await CreatePostAsync(admin, "viewer-one");
        await CreatePostAsync(admin, "viewer-two");

        var all = await admin.GetFromJsonAsync<JsonElement>("/api/admin/audit?action=posts.&pageSize=1");
        Assert.Equal(1, all.GetProperty("items").GetArrayLength());
        Assert.True(all.GetProperty("total").GetInt32() >= 2);
        Assert.Equal(1, all.GetProperty("pageSize").GetInt32());

        var today = DateTime.UtcNow.ToString("yyyy-MM-dd");
        var succeeded = await admin.GetFromJsonAsync<JsonElement>($"/api/admin/audit?outcome=succeeded&from={today}&to={today}&action=posts.create");
        Assert.NotEqual(0, succeeded.GetProperty("total").GetInt32());
        Assert.All(succeeded.GetProperty("items").EnumerateArray(), item => Assert.Equal("succeeded", item.GetProperty("outcome").GetString()));

        var future = await admin.GetFromJsonAsync<JsonElement>("/api/admin/audit?from=2099-01-01");
        Assert.Equal(0, future.GetProperty("total").GetInt32());
    }

    [Theory]
    [InlineData("to=9999-12-31")]
    [InlineData("from=0001-01-01")]
    [InlineData("from=2026-12-31&to=2026-01-01")]
    [InlineData("from=nope")]
    [InlineData("outcome=exploded")]
    [InlineData("outcome=1")]
    [InlineData("page=0")]
    [InlineData("pageSize=101")]
    public async Task An_invalid_filter_is_a_400_with_a_code_never_a_500(string query)
    {
        var admin = await api.AdminClientAsync();

        using var response = await admin.GetAsync($"/api/admin/audit?{query}");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.False(string.IsNullOrEmpty((await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString()));
    }

    [Fact]
    public async Task A_huge_page_number_is_an_empty_page_not_an_overflow()
    {
        var admin = await api.AdminClientAsync();

        var page = await admin.GetFromJsonAsync<JsonElement>($"/api/admin/audit?page={int.MaxValue}&pageSize=100");

        Assert.Equal(0, page.GetProperty("items").GetArrayLength());
    }

    [Fact]
    public async Task The_viewer_needs_a_session()
    {
        using var client = api.CreateHttpsClient();

        using var response = await client.GetAsync("/api/admin/audit");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
