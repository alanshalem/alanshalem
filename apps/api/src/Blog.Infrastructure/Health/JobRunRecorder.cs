using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Blog.Application.Abstractions;
using Blog.Domain;
using Blog.Infrastructure.Persistence;

namespace Blog.Infrastructure.Health;

/// <summary>
/// One upsert per run on <c>job_run</c> (keyed by the job's name): the table never holds more rows than there are jobs.
/// A singleton on its own scope, so the hosted services can use it; it never throws, because the bookkeeping of a job must
/// not stop the job.
/// </summary>
internal sealed class JobRunRecorder(IServiceScopeFactory scopes, ILogger<JobRunRecorder> logger) : IJobRunRecorder
{
    public async Task RecordAsync(
        string jobName, DateTime ranAtUtc, bool succeeded, int durationMs, string? message, CancellationToken cancellationToken = default)
    {
        try
        {
            var text = JobRun.Truncate(message);
            var ranAt = ranAtUtc.ToUniversalTime();
            var duration = Math.Max(0, durationMs);
            await using var scope = scopes.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<BlogDbContext>().Database.ExecuteSqlAsync(
                $"""
                 INSERT INTO job_run ("Name", "LastRunAtUtc", "Succeeded", "DurationMs", "Message")
                 VALUES ({jobName}, {ranAt}, {succeeded}, {duration}, {text})
                 ON CONFLICT ("Name") DO UPDATE SET "LastRunAtUtc" = excluded."LastRunAtUtc", "Succeeded" = excluded."Succeeded",
                     "DurationMs" = excluded."DurationMs", "Message" = excluded."Message"
                 """,
                cancellationToken);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            logger.LogError(exception, "Could not record the run of {Job}.", jobName);
        }
    }
}
