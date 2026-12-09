namespace Blog.Api.Security;

/// <summary>
/// The public read beacon: 30 a minute per client network (an IPv4 address, or an IPv6 /64), then an immediate 429. A person reads a handful of posts a minute;
/// the limit lives in memory and is keyed by the network only while the window lasts, nothing is stored.
/// </summary>
internal static class ReadsRateLimit
{
    public const string PolicyName = "reads";

    private const int PermitLimit = 30;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(1);

    public static IServiceCollection AddReadsRateLimit(this IServiceCollection services) =>
        services.AddPerIpRateLimit(PolicyName, PermitLimit, Window, Http.ClientIp.NetworkOfClient);
}
