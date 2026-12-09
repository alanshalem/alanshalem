using Blog.Domain;
using Blog.Infrastructure.Audit;
using Blog.Infrastructure.Build;
using Blog.Infrastructure.Security;
using Microsoft.EntityFrameworkCore;

namespace Blog.Infrastructure.Persistence;

public sealed class BlogDbContext(DbContextOptions<BlogDbContext> options, IAuditPending? pendingAudit = null) : DbContext(options)
{
    public DbSet<Post> Posts => Set<Post>();

    public DbSet<PostRevision> PostRevisions => Set<PostRevision>();

    public DbSet<SiteSettings> SiteSettings => Set<SiteSettings>();

    public DbSet<MediaAsset> MediaAssets => Set<MediaAsset>();

    public DbSet<HeroImage> HeroImages => Set<HeroImage>();

    public DbSet<VideoAsset> VideoAssets => Set<VideoAsset>();

    /// <summary>What the admin did: the audit log.</summary>
    public DbSet<AuditEntry> AuditEntries => Set<AuditEntry>();

    /// <summary>What the system screen shows: recent warnings and errors, and the last run of each background job.</summary>
    public DbSet<ErrorEvent> ErrorEvents => Set<ErrorEvent>();

    public DbSet<JobRun> JobRuns => Set<JobRun>();

    /// <summary>Reads per post and day: a number, never a visitor.</summary>
    public DbSet<PostRead> PostReads => Set<PostRead>();

    /// <summary>A single row: the pending regeneration (<see cref="DurableSiteBuildTrigger"/>). Internal, like its type.</summary>
    internal DbSet<SiteBuildState> SiteBuildStates => Set<SiteBuildState>();

    /// <summary>A single row: the admin session epoch (<see cref="AdminSessionEpoch"/>). Internal, like its type.</summary>
    internal DbSet<AdminSessionState> AdminSessionStates => Set<AdminSessionState>();

    // The audit line of an admin request travels in the request's first save that writes anything: one transaction, so a
    // change is never stored without its line, nor a line without its change. A save that fails puts the line back.
    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        var audit = AttachPendingAudit();
        try
        {
            var saved = base.SaveChanges(acceptAllChangesOnSuccess);
            if (audit is not null)
            {
                pendingAudit!.Saved();
            }

            return saved;
        }
        catch
        {
            ReleasePendingAudit(audit);
            throw;
        }
    }

    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        var audit = AttachPendingAudit();
        try
        {
            var saved = await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
            if (audit is not null)
            {
                pendingAudit!.Saved();
            }

            return saved;
        }
        catch
        {
            ReleasePendingAudit(audit);
            throw;
        }
    }

    private AuditEntry? AttachPendingAudit()
    {
        // A save that writes nothing carries no line: the request's own completion records it.
        if (pendingAudit is null || !ChangeTracker.HasChanges() || pendingAudit.TakeForSave() is not { } entry)
        {
            return null;
        }

        AuditEntries.Add(entry);
        return entry;
    }

    private void ReleasePendingAudit(AuditEntry? entry)
    {
        if (entry is null)
        {
            return;
        }

        Entry(entry).State = EntityState.Detached;
        pendingAudit!.NotSaved();
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder) =>
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(BlogDbContext).Assembly);
}
