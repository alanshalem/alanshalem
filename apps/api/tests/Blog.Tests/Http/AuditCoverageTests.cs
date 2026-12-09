using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Blog.Api.Audit;
using Blog.Application.Audit;

namespace Blog.Tests.Http;

/// <summary>
/// Every admin mutation is audited, and a new one cannot skip it by being forgotten: the real route table is walked,
/// and each route that changes data under /api/admin or /api/auth has to say how it is audited
/// (<c>.Audited(...)</c>) or why it is not (<c>.NotAudited("reason")</c>).
/// </summary>
[Collection(ApiCollection.Name)]
public class AuditCoverageTests(ApiFactory api)
{
    /// <summary>
    /// The actions the code writes itself and no route carries: the login and logout endpoints (their routes say why they are not
    /// audited by the middleware) and the export, which audits before the first byte.
    /// </summary>
    private static readonly string[] WrittenByCode =
    [
        AuditActions.AuthLoginSucceeded, AuditActions.AuthLoginFailed, AuditActions.AuthLogout,
        AuditActions.ExportsDownload,
    ];

    [Fact]
    public void Every_route_that_changes_data_says_how_it_is_audited()
    {
        var mutations = Mutations();
        Assert.NotEmpty(mutations);

        var undeclared = mutations
            .Where(route => route.Endpoint.Metadata.GetMetadata<AuditedMetadata>() is null
                && route.Endpoint.Metadata.GetMetadata<NotAuditedMetadata>() is null)
            .Select(route => $"{route.Method} {route.Pattern}")
            .ToList();

        Assert.True(undeclared.Count == 0, "Routes that change data without .Audited(...) or .NotAudited(...): " + string.Join(", ", undeclared));
    }

    [Fact]
    public void A_route_is_audited_or_not_audited_never_both_and_a_reason_is_never_blank()
    {
        foreach (var route in Mutations())
        {
            var audited = route.Endpoint.Metadata.GetMetadata<AuditedMetadata>();
            var notAudited = route.Endpoint.Metadata.GetMetadata<NotAuditedMetadata>();

            Assert.False(audited is not null && notAudited is not null, $"{route.Method} {route.Pattern} is both audited and not audited.");
            if (notAudited is not null)
            {
                Assert.False(string.IsNullOrWhiteSpace(notAudited.Reason), $"{route.Method} {route.Pattern} gives no reason.");
            }
        }
    }

    [Fact]
    public void Every_audited_action_is_a_known_key_used_by_one_route_and_every_key_is_used()
    {
        var used = Mutations()
            .Select(route => route.Endpoint.Metadata.GetMetadata<AuditedMetadata>()?.Action)
            .Where(action => action is not null)
            .Cast<string>()
            .ToList();

        Assert.All(used, action => Assert.Contains(action, AuditActions.All));
        Assert.Equal(used.Count, used.Distinct().Count());
        Assert.Equal(
            [.. AuditActions.All.Order(StringComparer.Ordinal)],
            [.. used.Concat(WrittenByCode).Order(StringComparer.Ordinal)]);
        Assert.Equal(AuditActions.All.Count, AuditActions.All.Distinct().Count());
        Assert.All(AuditActions.All, action => Assert.Matches("^[a-z]+(-[a-z]+)*\\.[a-z]+(-[a-z]+)*(\\.[a-z]+(-[a-z]+)*)?$", action));
    }

    [Fact]
    public void An_audited_route_names_a_route_value_that_exists_or_none()
    {
        foreach (var route in Mutations())
        {
            if (route.Endpoint.Metadata.GetMetadata<AuditedMetadata>()?.Target is { } target)
            {
                Assert.True(
                    route.Endpoint.RoutePattern.Parameters.Any(parameter => parameter.Name == target),
                    $"{route.Method} {route.Pattern} audits the target '{target}', which is not in its route.");
            }
        }
    }

    private List<(string Method, string Pattern, RouteEndpoint Endpoint)> Mutations() =>
        [.. api.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>()
            .SelectMany(endpoint => (endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()?.HttpMethods ?? ["GET"])
                .Select(method => (Method: method, Pattern: "/" + endpoint.RoutePattern.RawText!.Trim('/'), Endpoint: endpoint)))
            .Where(route => route.Method is not ("GET" or "HEAD" or "OPTIONS")
                && (route.Pattern.StartsWith("/api/admin/", StringComparison.Ordinal) || route.Pattern.StartsWith("/api/auth/", StringComparison.Ordinal)))];
}
