namespace Blog.Api.Audit;

/// <summary>Endpoint metadata: this route is audited under <see cref="Action"/>. <see cref="Target"/> is the route value that names what it is done to.</summary>
internal sealed record AuditedMetadata(string Action, string? Target);

/// <summary>Endpoint metadata: this route changes data but is not audited here, and says why (it audits itself, or it changes nothing).</summary>
internal sealed record NotAuditedMetadata(string Reason);

internal static class AuditEndpointConventions
{
    /// <summary>
    /// Audits the route: <see cref="AuditMiddleware"/> writes who, what, to what, from where and how it ended, in the same
    /// transaction as the change. Request bodies are never read, so a password sent to a route never reaches the log on
    /// its own.
    /// </summary>
    /// <param name="action">One of <c>AuditActions</c>.</param>
    /// <param name="target">The route value that names the record (<c>id</c>, <c>key</c>); null when the route has none.</param>
    public static TBuilder Audited<TBuilder>(this TBuilder builder, string action, string? target = "id")
        where TBuilder : IEndpointConventionBuilder =>
        builder.WithMetadata(new AuditedMetadata(action, target));

    /// <summary>
    /// Says why a route that changes data is not audited by the middleware. Required: a new mutation cannot skip the audit
    /// by being forgotten (<c>AuditCoverageTests</c> walks the route table).
    /// </summary>
    public static TBuilder NotAudited<TBuilder>(this TBuilder builder, string reason)
        where TBuilder : IEndpointConventionBuilder =>
        builder.WithMetadata(new NotAuditedMetadata(reason));
}
