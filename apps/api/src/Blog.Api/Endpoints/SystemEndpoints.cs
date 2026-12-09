using Blog.Application.Abstractions;
using Blog.Application.Health;

namespace Blog.Api.Endpoints;

public static class SystemEndpoints
{
    /// <summary>The system screen's data inside the /api/admin group (session cookie): read only.</summary>
    public static RouteGroupBuilder MapAdminSystemEndpoints(this RouteGroupBuilder admin)
    {
        var system = admin.MapGroup("/system");

        // The host's last backup and last copy off the server. A missing or broken file is a 200 that says so.
        system.MapGet("/backup", (IBackupStatusReader reader, CancellationToken ct) => reader.ReadAsync(ct));

        // The recent errors (?level=error|warning) and the background jobs.
        system.MapGet("/health", (string? level, SystemHealthService service, CancellationToken ct) => service.GetAsync(level, ct));

        return admin;
    }
}
