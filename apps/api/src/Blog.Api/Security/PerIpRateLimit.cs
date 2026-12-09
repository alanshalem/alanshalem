using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

namespace Blog.Api.Security;

/// <summary>
/// The one shape of every rate limit of the API: a fixed window per client IP (the real client's, see
/// <see cref="TrustedProxies"/>), no queue: the request over the limit is an immediate 429 (a problem, by
/// UseStatusCodePages). Each limit (<see cref="LoginRateLimit"/>,
/// <see cref="PublishRateLimit"/>, <see cref="ReadsRateLimit"/>) is a named policy its route requires.
/// </summary>
internal static class PerIpRateLimit
{
    public static IServiceCollection AddPerIpRateLimit(
        this IServiceCollection services, string policyName, int permitLimit, TimeSpan window, Func<HttpContext, string?>? keyOf = null) =>
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy(policyName, httpContext => RateLimitPartition.GetFixedWindowLimiter(
                (keyOf?.Invoke(httpContext) ?? httpContext.Connection.RemoteIpAddress?.ToString()) ?? "unknown",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = permitLimit, Window = window, QueueLimit = 0 }));
        });
}
