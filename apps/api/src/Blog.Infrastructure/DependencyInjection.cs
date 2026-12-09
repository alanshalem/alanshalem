using Blog.Application.Abstractions;
using Blog.Infrastructure.Audit;
using Blog.Infrastructure.Backup;
using Blog.Infrastructure.Build;
using Blog.Infrastructure.Health;
using Blog.Infrastructure.Reads;
using Blog.Infrastructure.Media;
using Blog.Infrastructure.Persistence;
using Blog.Infrastructure.Scheduling;
using Blog.Infrastructure.Security;
using Blog.Infrastructure.Videos;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Blog.Infrastructure;

public static class DependencyInjection
{
    // Relative to the working directory: in development, the project's data/; the container configures another one.
    private const string DefaultConnectionString = "Data Source=data/blog.db";

    /// <summary>The database connection string: the API's and the command-line backup mode's.</summary>
    public static string ConnectionStringOf(IConfiguration configuration) =>
        configuration.GetConnectionString("Blog") ?? DefaultConnectionString;

    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        // BuilderOptions is bound and validated once, by the host (Program.cs): the API also checks its token on
        // /api/internal, and a missing token must stop the API at startup.
        services.Configure<MediaOptions>(configuration.GetSection("Media"));
        services.Configure<VideoOptions>(configuration.GetSection("Video"));

        services.AddDbContext<BlogDbContext>(options => options.UseSqlite(ConnectionStringOf(configuration)));
        services.AddScoped<DatabaseReadiness>();

        services.AddScoped<IPostRepository, PostRepository>();
        services.AddScoped<ISiteSettingsRepository, SiteSettingsRepository>();
        services.AddScoped<IMediaAssetRepository, MediaAssetRepository>();
        services.AddScoped<IHeroImageRepository, HeroImageRepository>();
        services.AddScoped<IVideoAssetRepository, VideoAssetRepository>();
        services.AddSingleton<IClock, SystemClock>();

        // Singleton: keeps in memory the session epoch, which is checked on every request with a session.
        services.AddSingleton<IAdminSessionEpoch, AdminSessionEpoch>();
        services.AddSingleton<IMediaStorage, DiskMediaStorage>();

        // Singleton: its semaphore is what guarantees a single image is processed at a time in the whole process.
        services.AddSingleton<IImageProcessor, NetVipsImageProcessor>();

        // Videos: a single worker consumes the queue, so one video is processed at a time (ffmpeg uses a lot of CPU).
        // The worker takes VideoProcessor (Application) from the container: the API registers it with the other use cases.
        services.AddSingleton<IVideoTranscoder, FfmpegVideoTranscoder>();
        services.AddSingleton<IVideoStaging, DiskVideoStaging>();
        services.AddSingleton<ChannelVideoQueue>();
        services.AddSingleton<IVideoQueue>(provider => provider.GetRequiredService<ChannelVideoQueue>());
        services.AddHostedService<VideoProcessingWorker>();

        // Scheduled publishing: takes PostService (Application) from the container, like the video worker.
        services.AddHostedService<ScheduledPublishingWorker>();

        // Site regeneration: every use case and the scheduled publishing request it through the durable trigger (a mark
        // in the database + an HTTP send); the worker retries the mark the builder did not accept.
        services.AddScoped<DurableSiteBuildTrigger>();
        services.AddScoped<ISiteBuildTrigger>(provider => provider.GetRequiredService<DurableSiteBuildTrigger>());
        services.AddHostedService<SiteRebuildWorker>();
        services.AddHttpClient<IBuildRequestSender, HttpBuildRequestSender>(client => client.Timeout = HttpBuildRequestSender.RequestTimeout);

        // The builder's status and the history of its builds (the admin's publish screen); both senders leave their last
        // request in one shared log, which is how the screen knows a request never got there.
        services.AddSingleton<IBuildRequestLog, BuildRequestLog>();
        services.AddHttpClient<ISiteBuilderStatus, HttpSiteBuilderStatus>(client => client.Timeout = HttpBuildRequestSender.RequestTimeout);

        // The audit log: one trail per request, which the request's DbContext also asks while it saves.
        services.AddScoped<AuditTrail>();
        services.AddScoped<IAuditTrail>(provider => provider.GetRequiredService<AuditTrail>());
        services.AddScoped<IAuditPending>(provider => provider.GetRequiredService<AuditTrail>());
        services.AddScoped<IAuditLogRepository, AuditLogRepository>();

        // The system screen: the logger queues warnings and errors (a provider next to the others, never instead of them),
        // a background job writes them, and every job keeps its last run in job_run.
        services.AddHttpContextAccessor();
        services.AddSingleton<ErrorEventQueue>();
        services.AddSingleton<ErrorEventStore>();
        services.AddSingleton<ILoggerProvider, ErrorCaptureLoggerProvider>();
        services.AddSingleton<IJobRunRecorder, JobRunRecorder>();
        services.AddScoped<IErrorEventRepository, ErrorEventRepository>();
        services.AddScoped<IJobRunRepository, JobRunRepository>();

        services.AddSingleton<ErrorEventWriter>();
        services.AddHostedService(provider => provider.GetRequiredService<ErrorEventWriter>());

        // The backup card: the host's status file, read-only. A missing file is not an error (no backup data yet).
        services.AddOptions<BackupStatusOptions>().Bind(configuration.GetSection(BackupStatusOptions.Section));
        services.AddSingleton<IBackupStatusReader, FileBackupStatusReader>();

        // Reads per post: the counter and the report, and the in-memory daily deduplication (never persisted).
        services.AddScoped<PostReadStore>();
        services.AddScoped<IPostReadCounter>(provider => provider.GetRequiredService<PostReadStore>());
        services.AddScoped<IPostReadRepository>(provider => provider.GetRequiredService<PostReadStore>());

        return services;
    }
}
