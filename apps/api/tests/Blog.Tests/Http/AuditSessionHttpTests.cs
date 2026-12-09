using System.Net;
using Blog.Application.Audit;
using Blog.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Blog.Tests.Http;

/// <summary>
/// Logins and logouts in the audit log. A factory of its own: a logout revokes every session, so it would log the other
/// tests out.
/// </summary>
public sealed class AuditSessionHttpTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    private async Task<List<Blog.Domain.AuditEntry>> LinesAsync(string action)
    {
        await using var scope = api.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<BlogDbContext>().AuditEntries.AsNoTracking()
            .Where(entry => entry.Action == action).OrderBy(entry => entry.AtUtc).ToListAsync();
    }

    private static async Task<HttpResponseMessage> SendAsync(HttpClient client, string url, object? body = null, string? from = null)
    {
        using var request = ApiFactory.Mutation(HttpMethod.Post, url, body is null ? null : ApiFactory.JsonContent(body));
        if (from is not null)
        {
            request.Headers.Add(ApiFactory.RemoteIpHeader, from);
        }

        return await client.SendAsync(request);
    }

    [Fact]
    public async Task A_good_login_and_a_logout_are_recorded_and_a_logout_without_a_session_is_not()
    {
        using var client = api.CreateHttpsClient();
        using var login = await SendAsync(client, "/api/auth/login", new { password = ApiFactory.Password }, from: "198.51.100.88");
        Assert.Equal(HttpStatusCode.NoContent, login.StatusCode);
        Assert.Single(await LinesAsync(AuditActions.AuthLoginSucceeded), entry => entry.IpAddress == "198.51.100.88");

        var logouts = (await LinesAsync(AuditActions.AuthLogout)).Count;
        using var anonymousClient = api.CreateHttpsClient();
        using var anonymous = await SendAsync(anonymousClient, "/api/auth/logout");
        Assert.Equal(HttpStatusCode.NoContent, anonymous.StatusCode);
        Assert.Equal(logouts, (await LinesAsync(AuditActions.AuthLogout)).Count);

        using var withSession = await SendAsync(client, "/api/auth/logout", from: "198.51.100.88");
        Assert.Equal(HttpStatusCode.NoContent, withSession.StatusCode);
        Assert.Equal(logouts + 1, (await LinesAsync(AuditActions.AuthLogout)).Count);
    }

}
