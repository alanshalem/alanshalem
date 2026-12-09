namespace Blog.Api.Http;

/// <summary>
/// The client's IP as the API knows it: the connection's address, which the forwarded-headers middleware
/// (<c>TrustedProxies</c>) has already replaced with the real client's when, and only when, the request came from a trusted
/// proxy. The same address the rate limits and the log lines use; the audit log never believes a header of its own.
/// </summary>
internal static class ClientIp
{
    public static string? Of(HttpContext context) => context.Connection.RemoteIpAddress?.ToString();
}
