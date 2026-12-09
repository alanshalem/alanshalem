using Microsoft.AspNetCore.Http;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Blog.Application.Abstractions;
using Blog.Application.Health;
using Blog.Domain;
using Blog.Infrastructure.Health;
using Blog.Infrastructure.Persistence;

namespace Blog.Tests;

/// <summary>
/// The recent errors of the system screen: the logger hands warnings and errors to a bounded queue and returns at
/// once; a background job writes them in batches to a table that is pruned to 30 days and 5 000 rows. Nothing the writer
/// itself logs while it writes is queued (a broken database must not turn its own errors into an endless loop), and
/// nothing sensitive is stored.
/// </summary>
public class ErrorCaptureTests
{
    private static readonly DateTime Now = new(2026, 12, 9, 12, 0, 0, DateTimeKind.Utc);

    // ----- The logger -----

    [Fact]
    public void A_warning_and_an_error_are_queued_with_their_source_message_exception_and_request_path()
    {
        var queue = new ErrorEventQueue();
        using var provider = new ErrorCaptureLoggerProvider(queue, new HttpContextAccessor { HttpContext = new DefaultHttpContext { Request = { Path = "/api/admin/works" } } });
        var logger = provider.CreateLogger("Blog.Api.Endpoints.WorkEndpoints");

        logger.LogWarning("The builder answered {StatusCode} to a rebuild request.", 502);
        logger.LogError(new InvalidOperationException("boom"), "Unhandled error in {Method}", "PUT");
        logger.LogCritical("Out of disk");

        var events = queue.Drain(10);
        Assert.Equal([ErrorLevels.Warning, ErrorLevels.Error, ErrorLevels.Critical], events.Select(item => item.Level));
        Assert.Equal("The builder answered 502 to a rebuild request.", events[0].Message);
        Assert.Equal("Blog.Api.Endpoints.WorkEndpoints", events[0].Source);
        Assert.Equal("/api/admin/works", events[0].RequestPath);
        Assert.Null(events[0].Exception);
        Assert.Equal("Unhandled error in PUT", events[1].Message);
        Assert.Contains("InvalidOperationException: boom", events[1].Exception, StringComparison.Ordinal);
        Assert.Equal(DateTimeKind.Utc, events[0].AtUtc.Kind);
    }

    [Fact]
    public void Information_and_below_are_never_queued_and_a_request_is_not_needed()
    {
        var queue = new ErrorEventQueue();
        using var provider = new ErrorCaptureLoggerProvider(queue);
        var logger = provider.CreateLogger("Any");

        logger.LogInformation("fine");
        logger.LogDebug("fine");
        logger.LogTrace("fine");
        logger.LogWarning("outside a request");

        var only = Assert.Single(queue.Drain(10));
        Assert.Null(only.RequestPath);
    }

    [Fact]
    public void What_is_logged_is_masked_and_cut_before_it_is_kept()
    {
        var queue = new ErrorEventQueue();
        using var provider = new ErrorCaptureLoggerProvider(queue);
        var logger = provider.CreateLogger("Any");

        logger.LogError(
            new InvalidOperationException("Server=db;Password=hunter2;Timeout=5 calling https://ana:hunter3@host/x"),
            "Failed with CAPTCHA_SECRET=abc123 and a body of {Size} chars: {Text}",
            9_000,
            new string('x', 9_000));

        var stored = Assert.Single(queue.Drain(10));
        Assert.DoesNotContain("hunter", stored.Message + stored.Exception, StringComparison.Ordinal);
        Assert.DoesNotContain("abc123", stored.Message, StringComparison.Ordinal);
        Assert.Contains("CAPTCHA_SECRET=***", stored.Message, StringComparison.Ordinal);
        Assert.Contains("Password=***", stored.Exception, StringComparison.Ordinal);
        Assert.Contains("https://ana:***@host/x", stored.Exception, StringComparison.Ordinal);
        Assert.Equal(ErrorEvent.MaxMessageLength, stored.Message.Length);
        Assert.True(stored.Exception!.Length <= ErrorEvent.MaxExceptionLength);
    }

    [Fact]
    public void Nothing_is_queued_while_the_writer_writes()
    {
        var queue = new ErrorEventQueue();
        using var provider = new ErrorCaptureLoggerProvider(queue);
        var logger = provider.CreateLogger("Any");

        using (ErrorEventQueue.Suppress())
        {
            logger.LogError("while writing");
            Assert.True(ErrorEventQueue.IsSuppressed);
        }

        Assert.False(ErrorEventQueue.IsSuppressed);
        logger.LogError("after");
        Assert.Equal("after", Assert.Single(queue.Drain(10)).Message);
    }

    [Fact]
    public void The_queue_is_bounded_and_drops_the_oldest_first()
    {
        var queue = new ErrorEventQueue();
        for (var i = 0; i < ErrorEventQueue.Capacity + 25; i++)
        {
            Assert.True(queue.TryEnqueue(Event(i)));
        }

        var kept = queue.Drain(ErrorEventQueue.Capacity + 100);
        Assert.Equal(ErrorEventQueue.Capacity, kept.Count);
        Assert.Equal("event 25", kept[0].Message);
        Assert.Equal($"event {ErrorEventQueue.Capacity + 24}", kept[^1].Message);
        Assert.Empty(queue.Drain(10));
    }

    [Fact]
    public void Drain_takes_at_most_what_it_is_asked_oldest_first()
    {
        var queue = new ErrorEventQueue();
        for (var i = 0; i < 5; i++)
        {
            queue.TryEnqueue(Event(i));
        }

        Assert.Equal(["event 0", "event 1"], queue.Drain(2).Select(item => item.Message));
        Assert.Equal(3, queue.Drain(10).Count);
    }

    // ----- The writer -----

    [Fact]
    public async Task A_flush_writes_the_queue_and_records_the_job()
    {
        await using var database = await StartedAsync();
        var (queue, writer, _) = Writer(database);
        queue.TryEnqueue(Event(1));
        queue.TryEnqueue(Event(2));

        await writer.FlushOnceAsync();

        Assert.Equal(["event 2", "event 1"], await MessagesAsync(database));
        var run = Assert.Single(await RunsAsync(database), item => item.Name == BackgroundJobs.ErrorEvents);
        Assert.True(run.Succeeded);
        Assert.Equal("2 written", run.Message);
    }

    [Fact]
    public async Task A_flush_with_nothing_queued_writes_and_records_nothing()
    {
        await using var database = await StartedAsync();
        var (_, writer, _) = Writer(database);

        await writer.FlushOnceAsync();

        Assert.Empty(await RunsAsync(database));
    }

    [Fact]
    public async Task A_failing_write_is_recorded_as_a_failed_job_and_never_fed_back_into_the_queue()
    {
        await using var database = await StartedAsync();
        var queue = new ErrorEventQueue();
        using var provider = new ErrorCaptureLoggerProvider(queue);
        using var loggers = LoggerFactory.Create(builder => builder.AddProvider(provider));
        var store = new FailingStore(database.Services.GetRequiredService<IServiceScopeFactory>(), loggers.CreateLogger("Store"));
        var writer = new ErrorEventWriter(queue, store, database.Services.GetRequiredService<IJobRunRecorder>(), loggers.CreateLogger<ErrorEventWriter>());
        queue.TryEnqueue(Event(1));

        await writer.FlushOnceAsync();
        await writer.FlushOnceAsync();

        // The store logged an error and the writer a warning while writing: none of them is captured.
        Assert.Empty(queue.Drain(10));
        var run = Assert.Single(await RunsAsync(database), item => item.Name == BackgroundJobs.ErrorEvents);
        Assert.False(run.Succeeded);
        Assert.Contains("disk is full", run.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task The_prune_job_deletes_what_is_old_and_records_how_many()
    {
        await using var database = await StartedAsync();
        var (_, writer, store) = Writer(database);
        await store.WriteAsync([Event(1, Now.AddDays(-31)), Event(2, Now.AddDays(-1))], CancellationToken.None);

        await writer.PruneOnceAsync(CancellationToken.None);

        Assert.Equal(["event 2"], await MessagesAsync(database));
        var run = Assert.Single(await RunsAsync(database), item => item.Name == BackgroundJobs.ErrorEventsPrune);
        Assert.True(run.Succeeded);
        Assert.Equal("1 deleted", run.Message);
    }

    // ----- The table -----

    [Fact]
    public async Task Events_older_than_thirty_days_are_pruned()
    {
        await using var database = await StartedAsync();
        var store = new ErrorEventStore(database.Services.GetRequiredService<IServiceScopeFactory>());
        await store.WriteAsync([Event(1, Now.AddDays(-31)), Event(2, Now.AddDays(-29)), Event(3, Now.AddDays(-1))], CancellationToken.None);

        var removed = await store.PruneAsync(Now, CancellationToken.None);

        Assert.Equal(1, removed);
        Assert.Equal(["event 3", "event 2"], await MessagesAsync(database));
    }

    [Fact]
    public async Task Events_past_the_row_cap_are_pruned_the_newest_stay()
    {
        await using var database = await StartedAsync();
        var store = new ErrorEventStore(database.Services.GetRequiredService<IServiceScopeFactory>()) { MaxRows = 3, TrimEvery = 1_000 };
        // The first write trims whatever an earlier run left behind: this one has nothing to trim.
        await store.WriteAsync([Event(0, Now.AddDays(-10))], CancellationToken.None);
        await store.WriteAsync([Event(1, Now.AddDays(-5)), Event(2, Now.AddDays(-4)), Event(3, Now.AddDays(-3)), Event(4, Now.AddDays(-2)), Event(5, Now.AddDays(-1))], CancellationToken.None);
        Assert.Equal(6, (await MessagesAsync(database)).Count);

        var removed = await store.PruneAsync(Now, CancellationToken.None);

        Assert.Equal(3, removed);
        Assert.Equal(["event 5", "event 4", "event 3"], await MessagesAsync(database));
    }

    [Fact]
    public async Task A_storm_of_errors_cannot_outgrow_the_cap_between_prunes()
    {
        await using var database = await StartedAsync();
        var store = new ErrorEventStore(database.Services.GetRequiredService<IServiceScopeFactory>()) { MaxRows = 10, TrimEvery = 5 };

        for (var batch = 0; batch < 20; batch++)
        {
            await store.WriteAsync([.. Enumerable.Range(batch * 3, 3).Select(i => Event(i, Now.AddSeconds(i)))], CancellationToken.None);
            var rows = (await MessagesAsync(database)).Count;
            Assert.True(rows <= store.MaxRows + store.TrimEvery - 1, $"{rows} rows after batch {batch}.");
        }

        // What stays is the newest.
        Assert.Contains("event 59", await MessagesAsync(database));
    }

    [Fact]
    public async Task Writing_nothing_touches_nothing()
    {
        await using var database = await StartedAsync();
        var store = new ErrorEventStore(database.Services.GetRequiredService<IServiceScopeFactory>());

        Assert.Equal(0, await store.WriteAsync([], CancellationToken.None));
        Assert.Empty(await MessagesAsync(database));
    }

    // ----- The job runs -----

    [Fact]
    public async Task A_job_has_one_row_that_each_run_overwrites()
    {
        await using var database = await StartedAsync();
        var recorder = database.Services.GetRequiredService<IJobRunRecorder>();

        await recorder.RecordAsync("cv-retention", Now, false, 120, "boom");
        await recorder.RecordAsync("cv-retention", Now.AddDays(1), true, 80, "0 applications");
        await recorder.RecordAsync("other", Now, true, -5, new string('x', 900));

        var runs = await RunsAsync(database);
        Assert.Equal(2, runs.Count);
        var retention = runs.Single(run => run.Name == "cv-retention");
        Assert.True(retention.Succeeded);
        Assert.Equal(Now.AddDays(1), retention.LastRunAtUtc);
        Assert.Equal(DateTimeKind.Utc, retention.LastRunAtUtc.Kind);
        Assert.Equal(80, retention.DurationMs);
        Assert.Equal("0 applications", retention.Message);
        var other = runs.Single(run => run.Name == "other");
        Assert.Equal(0, other.DurationMs);
        Assert.Equal(JobRun.MaxMessageLength, other.Message!.Length);
    }

    [Fact]
    public async Task Recording_a_run_never_throws_even_when_the_database_is_gone()
    {
        // No migrations applied: there is no table.
        await using var database = new SqliteTestDatabase();

        await database.Services.GetRequiredService<IJobRunRecorder>().RecordAsync("cv-retention", Now, true, 1, null);

        Assert.Contains(database.Logs.Entries, entry => entry.Message.StartsWith("Could not record the run of cv-retention", StringComparison.Ordinal));
    }

    // ----- The health of the jobs -----

    [Theory]
    [InlineData(null, null, 24, "neverRan")]
    [InlineData(1, true, 24, "ok")]
    [InlineData(1, false, 24, "failing")]
    [InlineData(40, true, 24, "ok")]
    [InlineData(54, true, 24, "stalled")]
    [InlineData(1000, true, null, "ok")]
    [InlineData(1000, false, null, "failing")]
    public void A_job_is_ok_failing_stalled_or_never_run(int? hoursAgo, bool? succeeded, int? everyHours, string expected)
    {
        DateTime? lastRun = hoursAgo is { } hours ? Now.AddHours(-hours) : null;
        TimeSpan? every = everyHours is { } e ? TimeSpan.FromHours(e) : null;

        Assert.Equal(expected, BackgroundJobs.StatusOf(lastRun, succeeded, every, Now));
    }

    [Fact]
    public async Task The_health_lists_every_job_even_one_that_never_ran_the_recent_events_and_the_counts_of_the_last_day()
    {
        await using var database = await StartedAsync();
        var clock = new MutableClock(Now);
        await database.Services.GetRequiredService<ErrorEventStore>()
            .WriteAsync(
            [
                Event(1, Now.AddHours(-30), ErrorLevels.Error),
                Event(2, Now.AddHours(-3), ErrorLevels.Error),
                Event(3, Now.AddHours(-2), ErrorLevels.Critical),
                Event(4, Now.AddHours(-1), ErrorLevels.Warning),
            ],
            CancellationToken.None);
        await database.Services.GetRequiredService<IJobRunRecorder>().RecordAsync(BackgroundJobs.ScheduledPublishing, Now.AddMinutes(-1), true, 40, "0 posts");

        var health = await database.InScopeAsync(services => new SystemHealthService(
            services.GetRequiredService<IErrorEventRepository>(), services.GetRequiredService<IJobRunRepository>(), clock).GetAsync(null, CancellationToken.None));

        Assert.Equal(["event 4", "event 3", "event 2", "event 1"], health.Errors.Select(item => item.Message));
        Assert.Equal(2, health.ErrorsLast24Hours);
        Assert.Equal(1, health.WarningsLast24Hours);
        Assert.Equal(BackgroundJobs.All.Select(job => job.Name), health.Jobs.Select(job => job.Name));
        var retention = health.Jobs.Single(job => job.Name == BackgroundJobs.ScheduledPublishing);
        Assert.Equal("ok", retention.Status);
        Assert.Equal(30, retention.ExpectedEverySeconds);
        Assert.Equal(40, retention.DurationMs);
        Assert.Equal("neverRan", health.Jobs.Single(job => job.Name == BackgroundJobs.ErrorEventsPrune).Status);
        Assert.Null(health.Jobs.Single(job => job.Name == BackgroundJobs.ErrorEvents).ExpectedEverySeconds);
        Assert.Equal(30, health.RetentionDays);
        Assert.Equal(5_000, health.MaxEvents);
    }

    [Theory]
    [InlineData("error", new[] { "event 3", "event 2" })]
    [InlineData("warning", new[] { "event 4" })]
    public async Task The_health_filters_by_level_and_errors_include_critical(string level, string[] expected)
    {
        await using var database = await StartedAsync();
        await database.Services.GetRequiredService<ErrorEventStore>()
            .WriteAsync(
            [
                Event(2, Now.AddHours(-3), ErrorLevels.Error),
                Event(3, Now.AddHours(-2), ErrorLevels.Critical),
                Event(4, Now.AddHours(-1), ErrorLevels.Warning),
            ],
            CancellationToken.None);

        var health = await database.InScopeAsync(services => new SystemHealthService(
            services.GetRequiredService<IErrorEventRepository>(), services.GetRequiredService<IJobRunRepository>(), new MutableClock(Now)).GetAsync(level, CancellationToken.None));

        Assert.Equal(expected, health.Errors.Select(item => item.Message));
    }

    [Fact]
    public async Task An_unknown_level_is_a_rule_error_on_its_field()
    {
        await using var database = await StartedAsync();

        var error = await Assert.ThrowsAsync<DomainException>(() => database.InScopeAsync(services => new SystemHealthService(
            services.GetRequiredService<IErrorEventRepository>(), services.GetRequiredService<IJobRunRepository>(), new MutableClock(Now)).GetAsync("fatal", CancellationToken.None)));

        Assert.Equal(MessageKeys.HealthInvalidLevel, error.UserMessage.Key);
    }

    // ----- helpers -----

    private static async Task<SqliteTestDatabase> StartedAsync()
    {
        var database = new SqliteTestDatabase();
        await database.InitializeAsync();
        return database;
    }

    private static (ErrorEventQueue Queue, ErrorEventWriter Writer, ErrorEventStore Store) Writer(SqliteTestDatabase database)
    {
        var queue = new ErrorEventQueue();
        var store = database.Services.GetRequiredService<ErrorEventStore>();
        var writer = new ErrorEventWriter(
            queue, store, database.Services.GetRequiredService<IJobRunRecorder>(), database.Services.GetRequiredService<ILogger<ErrorEventWriter>>());
        return (queue, writer, store);
    }

    private static ErrorEvent Event(int number, DateTime? at = null, string level = ErrorLevels.Error) =>
        ErrorEvents.Create(at ?? Now.AddSeconds(number), level, "Test", $"event {number}", null, null);

    private static async Task<List<string>> MessagesAsync(SqliteTestDatabase database) =>
        await database.InScopeAsync(async services => await services.GetRequiredService<BlogDbContext>().ErrorEvents
            .AsNoTracking().OrderByDescending(item => item.AtUtc).Select(item => item.Message).ToListAsync());

    private static async Task<List<JobRun>> RunsAsync(SqliteTestDatabase database) =>
        await database.InScopeAsync(async services => await services.GetRequiredService<BlogDbContext>().JobRuns.AsNoTracking().ToListAsync());

    /// <summary>A store whose database "is full": it logs an error of its own while failing, as a real one could.</summary>
    private sealed class FailingStore(IServiceScopeFactory scopes, ILogger log) : ErrorEventStore(scopes)
    {
        public override Task<int> WriteAsync(IReadOnlyCollection<ErrorEvent> events, CancellationToken cancellationToken)
        {
            log.LogError("Writing {Count} events failed.", events.Count);
            throw new SqliteException("disk is full", 13);
        }
    }
}
