using System.Net;
using System.Net.Http.Headers;
using Blog.Infrastructure.Build;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Blog.Tests;

/// <summary>The builder's status route as the API reads it: it sends the token, and anything that is not the builder's report is null.</summary>
public sealed class BuilderStatusReaderTests
{
    private const string Token = "builder-token-for-status-tests-0123456789";

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public List<HttpRequestMessage> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request);
            return Task.FromResult(respond(request));
        }
    }

    private sealed class Down : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            throw new HttpRequestException("connection refused");
    }

    private static HttpSiteBuilderStatus Reader(HttpMessageHandler handler, string url = "http://builder:4000/") =>
        new(new HttpClient(handler), Options.Create(new BuilderOptions { Url = url, Token = Token }), NullLogger<HttpSiteBuilderStatus>.Instance);

    private static HttpResponseMessage Json(HttpStatusCode status, string body) =>
        new(status) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };

    [Fact]
    public async Task A_good_report_is_read_and_the_request_carries_the_bearer_token_on_the_status_route()
    {
        var handler = new Handler(_ => Json(HttpStatusCode.OK,
            """{"active":"r1","version":"v1","busy":true,"history":[{"startedAt":"2026-12-09T10:00:00Z","finishedAt":"2026-12-09T10:01:00Z","ok":true,"durationMs":60000,"release":"r1","detail":"done"}]}"""));

        var report = await Reader(handler).GetReportAsync(default);

        Assert.NotNull(report);
        Assert.True(report.Busy);
        Assert.Equal("r1", report.Active);
        Assert.Single(report.History);
        var request = Assert.Single(handler.Requests);
        Assert.Equal(HttpMethod.Get, request.Method);
        Assert.Equal("http://builder:4000/status", request.RequestUri?.ToString());
        Assert.Equal(new AuthenticationHeaderValue("Bearer", Token), request.Headers.Authorization);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized, "{\"error\":\"unauthorized\"}")]
    [InlineData(HttpStatusCode.OK, "this is not json")]
    [InlineData(HttpStatusCode.OK, "[]")]
    [InlineData(HttpStatusCode.OK, "{\"hello\":1}")]
    public async Task Anything_that_is_not_the_builders_report_is_null(HttpStatusCode status, string body) =>
        Assert.Null(await Reader(new Handler(_ => Json(status, body))).GetReportAsync(default));

    [Fact]
    public async Task A_builder_that_is_down_is_null() =>
        Assert.Null(await Reader(new Down()).GetReportAsync(default));

    [Fact]
    public async Task Without_a_builder_url_nothing_is_asked()
    {
        var handler = new Handler(_ => Json(HttpStatusCode.OK, "{}"));

        Assert.Null(await Reader(handler, url: " ").GetReportAsync(default));
        Assert.Empty(handler.Requests);
    }
}
