using Blog.Api.Http;
using Blog.Application.Abstractions;
using Blog.Application.Audit;

namespace Blog.Api.Audit;

/// <summary>
/// Audits the routes marked <see cref="AuditEndpointConventions.Audited{TBuilder}"/>: it announces the action before the
/// handler runs (the handler's first save then carries the line, in its own transaction) and, afterwards, writes the line
/// itself when nothing was saved (a rejected request, an error, a change that changed nothing). It sits after the
/// authorization, so a request without a session is answered 401 and never reaches the log: what is recorded is what the
/// admin did. It wraps the whole endpoint, binding included, so a malformed body is recorded as rejected.
/// </summary>
internal static class AuditMiddleware
{
    public static IApplicationBuilder UseAudit(this IApplicationBuilder app) =>
        app.Use(async (context, next) =>
        {
            if (context.GetEndpoint()?.Metadata.GetMetadata<AuditedMetadata>() is not { } audited)
            {
                await next();
                return;
            }

            var audit = context.RequestServices.GetRequiredService<IAuditTrail>();
            audit.Begin(new AuditRecord
            {
                Action = audited.Action,
                Actor = context.User.Identity?.IsAuthenticated == true ? AuditActors.Admin : null,
                Target = audited.Target is { } name && context.Request.RouteValues.TryGetValue(name, out var value)
                    ? Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture)
                    : null,
                IpAddress = ClientIp.Of(context),
            });

            try
            {
                await next();
            }
            catch (Exception exception)
            {
                await audit.CompleteAsync(ApiExceptionHandler.StatusOf(exception), CancellationToken.None);
                throw;
            }

            await audit.CompleteAsync(context.Response.StatusCode, CancellationToken.None);
        });
}
