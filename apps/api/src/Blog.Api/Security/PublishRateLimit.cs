namespace Blog.Api.Security;

/// <summary>
/// "Publicar de nuevo" costs a whole build of the site: 6 requests a minute per client IP (<see cref="PerIpRateLimit"/>; there
/// is one admin), then an immediate 429 problem. Reading the status is not limited.
/// </summary>
internal static class PublishRateLimit
{
    public const string PolicyName = "publish";

    private const int PermitLimit = 6;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(1);

    public static IServiceCollection AddPublishRateLimit(this IServiceCollection services) =>
        services.AddPerIpRateLimit(PolicyName, PermitLimit, Window);
}
