using Blog.Api.Audit;
using Blog.Api.Http;
using Blog.Application;
using Blog.Application.Abstractions;
using Blog.Application.Audit;
using Blog.Application.Exports;
using Blog.Domain;

namespace Blog.Api.Endpoints;

public static class ExportEndpoints
{
    /// <summary>
    /// The posts as Markdown inside the /api/admin group (session cookie): one zip, a folder per language, front matter with
    /// the links to the translations. Audited <b>before</b> its first byte, and with no audit line there is no file.
    /// </summary>
    public static RouteGroupBuilder MapAdminExportEndpoints(this RouteGroupBuilder admin)
    {
        admin.MapGet("/exports/posts", async (PostExportService service, IAuditTrail audit, HttpContext http, CancellationToken ct) =>
        {
            var export = await service.ExportAsync(ct);
            var record = new AuditRecord { Action = AuditActions.ExportsDownload, Actor = AuditActors.Admin, Target = "posts", IpAddress = ClientIp.Of(http) };
            record.Details["posts"] = export.PostCount;

            if (!await audit.RecordAsync(record, AuditOutcome.Succeeded, CancellationToken.None))
            {
                throw new ServiceUnavailableException(MessageKeys.ExportAuditUnavailable);
            }

            return Results.File(export.Content, "application/zip", export.FileName);
        }).NotAudited("audits itself, before the first byte");

        return admin;
    }
}
