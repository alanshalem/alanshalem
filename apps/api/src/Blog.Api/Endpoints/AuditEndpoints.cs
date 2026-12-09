using Blog.Application.Audit;

namespace Blog.Api.Endpoints;

public static class AuditEndpoints
{
    /// <summary>The audit log's viewer inside the /api/admin group (session cookie): read only, newest first.</summary>
    public static RouteGroupBuilder MapAdminAuditEndpoints(this RouteGroupBuilder admin)
    {
        admin.MapGet("/audit", (string? action, string? outcome, string? from, string? to, int? page, int? pageSize, AuditLogService service, CancellationToken ct) =>
            service.SearchAsync(new AuditQuery(action, outcome, from, to, page, pageSize), ct));

        return admin;
    }
}
