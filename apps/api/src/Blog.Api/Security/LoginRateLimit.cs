namespace Blog.Api.Security;

/// <summary>
/// Brute-force protection on the login: 10 attempts every 15 minutes per IP (the real client's, see <see cref="TrustedProxies"/>).
/// No queue: attempt 11 is an immediate 429.
/// </summary>
internal static class LoginRateLimit
{
    public const string PolicyName = "login";

    private const int PermitLimit = 10;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(15);

    public static IServiceCollection AddLoginRateLimit(this IServiceCollection services) =>
        services.AddPerIpRateLimit(PolicyName, PermitLimit, Window);
}
