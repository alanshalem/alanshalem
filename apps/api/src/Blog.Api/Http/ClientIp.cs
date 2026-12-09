namespace Blog.Api.Http;

/// <summary>
/// The client's IP as the API knows it: the connection's address, which the forwarded-headers middleware
/// (<c>TrustedProxies</c>) has already replaced with the real client's when, and only when, the request came from a trusted
/// proxy. The same address the rate limits and the log lines use; the audit log never believes a header of its own.
/// </summary>
internal static class ClientIp
{
    /// <summary>
    /// The network a visitor counts as for the read beacon's limits and de-duplication: an IPv4 address as it is (/32) and an IPv6
    /// address by its first 64 bits (/64), because one household or host owns a whole /64 and can rotate through it at will.
    /// </summary>
    public static string? NetworkOf(System.Net.IPAddress? address)
    {
        if (address is null)
        {
            return null;
        }

        if (address.IsIPv4MappedToIPv6)
        {
            address = address.MapToIPv4();
        }

        if (address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
        {
            return address.ToString();
        }

        var bytes = address.GetAddressBytes();
        Array.Clear(bytes, 8, 8);
        return new System.Net.IPAddress(bytes) + "/64";
    }

    public static string? NetworkOfClient(HttpContext context) => NetworkOf(context.Connection.RemoteIpAddress);

    public static string? Of(HttpContext context) => context.Connection.RemoteIpAddress?.ToString();
}
