using Blog.Api.Audit;
using Blog.Api.Http;
using Blog.Api.Security;
using Blog.Application.Abstractions;
using Blog.Application.Audit;
using Blog.Domain;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace Blog.Api.Endpoints;

public static class AuthEndpoints
{
    public sealed record LoginRequest(string? Password);

    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/auth");

        // Both audit themselves: a failed login has no session for the middleware to see, and a logout without one is not an
        // admin's action (anyone could fill the log with it).
        group.MapPost("/login", LoginAsync).RequireRateLimiting(LoginRateLimit.PolicyName).NotAudited("audits itself: a failed login has no session");
        group.MapPost("/logout", (Delegate)LogoutAsync).NotAudited("audits itself, and only when there is a session");
        group.MapGet("/me", () => Results.Ok(new { authenticated = true })).RequireAuthorization();

        return app;
    }

    private static async Task<IResult> LoginAsync(
        LoginRequest request, HttpContext http, IOptions<AdminOptions> admin, IAdminSessionEpoch epoch, IAuditTrail audit, ILoggerFactory loggers)
    {
        // Same result and same cost (PBKDF2) whether the password is wrong or empty.
        if (!Pbkdf2PasswordHasher.Verify(request.Password ?? string.Empty, admin.Value.PasswordHash))
        {
            // To spot an attack in the logs: the IP (already resolved by TrustedProxies) and nothing the client sent.
            loggers.CreateLogger(typeof(AuthEndpoints)).LogWarning(
                "Failed login from {ClientIp}.", http.Connection.RemoteIpAddress?.ToString() ?? "unknown");
            await audit.RecordAsync(
                new AuditRecord { Action = AuditActions.AuthLoginFailed, IpAddress = ClientIp.Of(http) }, AuditOutcome.Rejected, CancellationToken.None);
            return Results.Unauthorized();
        }

        await AdminSession.SignInAsync(http, epoch);
        await audit.RecordAsync(
            new AuditRecord { Action = AuditActions.AuthLoginSucceeded, Actor = AuditActors.Admin, IpAddress = ClientIp.Of(http) },
            AuditOutcome.Succeeded,
            CancellationToken.None);
        return Results.NoContent();
    }

    /// <summary>
    /// With a valid session, besides deleting the cookie it revokes every issued one (a copied one too). Without a
    /// session it only deletes the cookie: otherwise anyone could log the admin out.
    /// </summary>
    private static async Task<IResult> LogoutAsync(HttpContext http, IAdminSessionEpoch epoch, IAuditTrail audit)
    {
        if (http.User.Identity?.IsAuthenticated == true)
        {
            // Without the request's token: if the client disconnects half way, the revocation completes anyway.
            await epoch.RevokeAllAsync(CancellationToken.None);
            await audit.RecordAsync(
                new AuditRecord { Action = AuditActions.AuthLogout, Actor = AuditActors.Admin, IpAddress = ClientIp.Of(http) },
                AuditOutcome.Succeeded,
                CancellationToken.None);
        }

        await http.SignOutAsync(AdminSession.Scheme);
        return Results.NoContent();
    }
}
