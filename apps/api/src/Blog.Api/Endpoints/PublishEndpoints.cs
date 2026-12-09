using Blog.Api.Audit;
using Blog.Api.Security;
using Blog.Application.Audit;
using Blog.Application.Publish;

namespace Blog.Api.Endpoints;

public static class PublishEndpoints
{
    /// <summary>Whether the site was updated after a save, and "publish again", inside the /api/admin group (session cookie).</summary>
    public static RouteGroupBuilder MapAdminPublishEndpoints(this RouteGroupBuilder admin)
    {
        var publish = admin.MapGroup("/publish");

        // The published release, whether the builder is building and the history of its latest builds.
        publish.MapGet("/", (PublishStatusService service, CancellationToken ct) => service.GetAsync(ct));

        // Asks for a rebuild now (durable: a builder that does not answer is retried every minute). 202: it builds in the
        // background; a builder that refuses right now is a 503 problem. Audited though it changes no row of ours.
        publish.MapPost("/", async (PublishStatusService service, CancellationToken ct) =>
            Results.Accepted("/api/admin/publish", await service.PublishAgainAsync(ct)))
            .RequireRateLimiting(PublishRateLimit.PolicyName)
            .Audited(AuditActions.PublishRequest, null);

        return admin;
    }
}
