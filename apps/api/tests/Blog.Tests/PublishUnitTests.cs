using Blog.Application.Abstractions;
using Blog.Application.Publish;

namespace Blog.Tests;

/// <summary>The publish state and the builder's status JSON, without HTTP.</summary>
public sealed class PublishUnitTests
{
    private static readonly DateTime Noon = new(2026, 12, 9, 12, 0, 0, DateTimeKind.Utc);

    private static BuilderBuild Build(bool ok, DateTime finished) => new(finished.AddSeconds(-30), finished, ok, 30_000, ok ? "r" : null, ok ? "ok" : "boom");

    private sealed class Builder(BuilderReport? report) : ISiteBuilderStatus
    {
        public Task<BuilderReport?> GetReportAsync(CancellationToken cancellationToken) => Task.FromResult(report);
    }

    private sealed class Log(BuildRequest? last) : IBuildRequestLog
    {
        public BuildRequest? Last { get; private set; } = last;

        public void Record(BuildRequest request) => Last = request;
    }

    private static Task<PublishStatusDto> StateAsync(BuilderReport? report, BuildRequest? request) =>
        new PublishStatusService(new Builder(report), new Log(request), new CountingBuildTrigger()).GetAsync(default);

    [Fact]
    public async Task Publish_state_is_published_failed_publishing_or_unknown_from_the_history_and_the_last_request()
    {
        var finished = Noon;
        Assert.Equal("published", (await StateAsync(new BuilderReport("a", "v", false, [Build(true, finished)]), null)).State);
        Assert.Equal("failed", (await StateAsync(new BuilderReport("a", "v", false, [Build(false, finished)]), null)).State);
        Assert.Equal("publishing", (await StateAsync(new BuilderReport("a", "v", true, [Build(true, finished)]), null)).State);
        Assert.Equal("unknown", (await StateAsync(new BuilderReport("a", "v", false, []), null)).State);
        Assert.Equal("unknown", (await StateAsync(null, null)).State);
    }

    [Fact]
    public async Task A_request_newer_than_the_last_build_is_publishing_when_accepted_and_failed_when_the_builder_never_got_it()
    {
        var report = new BuilderReport("a", "v", false, [Build(true, Noon)]);

        var accepted = await StateAsync(report, new BuildRequest(Noon.AddMinutes(1), true, null));
        var refused = await StateAsync(report, new BuildRequest(Noon.AddMinutes(1), false, "Could not reach the builder."));
        var older = await StateAsync(report, new BuildRequest(Noon.AddMinutes(-5), false, "old"));

        Assert.Equal("publishing", accepted.State);
        Assert.Equal("failed", refused.State);
        Assert.Equal("Could not reach the builder.", refused.RequestError);
        Assert.Equal("published", older.State);
        Assert.Null(older.RequestError);
    }

    [Fact]
    public void The_builders_status_JSON_is_read_and_a_malformed_build_record_is_dropped()
    {
        const string json = """
            {"active":"20261209115900","version":"v1","busy":false,"lastBuild":null,"history":[
              {"startedAt":"2026-12-09T11:58:00.000Z","finishedAt":"2026-12-09T11:59:00.000Z","ok":true,"durationMs":61000,"release":"20261209115900","detail":"done"},
              {"startedAt":"2026-12-09T10:58:00.000Z","finishedAt":"2026-12-09T10:59:00.000Z","ok":false,"durationMs":5000,"release":null,"detail":"astro build ended"},
              {"startedAt":"not a date","finishedAt":"2026-12-09T10:59:00.000Z","ok":true,"durationMs":1,"release":null,"detail":"x"}
            ]}
            """;

        var report = Blog.Infrastructure.Build.HttpSiteBuilderStatus.Parse(System.Text.Json.JsonDocument.Parse(json).RootElement);

        Assert.NotNull(report);
        Assert.Equal("20261209115900", report.Active);
        Assert.False(report.Busy);
        Assert.Equal([true, false], report.History.Select(build => build.Ok));
        Assert.Equal(new DateTime(2026, 12, 9, 11, 59, 0, DateTimeKind.Utc), report.History[0].FinishedAtUtc);
        Assert.Null(report.History[1].Release);
        Assert.Null(Blog.Infrastructure.Build.HttpSiteBuilderStatus.Parse(System.Text.Json.JsonDocument.Parse("""{"hello":1}""").RootElement));
    }
}
