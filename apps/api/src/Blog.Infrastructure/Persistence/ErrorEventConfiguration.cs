using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Blog.Domain;

namespace Blog.Infrastructure.Persistence;

internal sealed class ErrorEventConfiguration : IEntityTypeConfiguration<ErrorEvent>
{
    public void Configure(EntityTypeBuilder<ErrorEvent> builder)
    {
        builder.ToTable("error_event");
        builder.HasKey(item => item.Id);
        builder.Property(item => item.Id).ValueGeneratedNever();
        builder.Property(item => item.AtUtc).HasConversion(SqliteConventions.UtcConverter);
        builder.Property(item => item.Level).IsRequired().HasMaxLength(ErrorEvent.MaxLevelLength);
        builder.Property(item => item.Source).HasMaxLength(ErrorEvent.MaxSourceLength);
        builder.Property(item => item.Message).IsRequired().HasMaxLength(ErrorEvent.MaxMessageLength);
        builder.Property(item => item.Exception).HasMaxLength(ErrorEvent.MaxExceptionLength);
        builder.Property(item => item.RequestPath).HasMaxLength(ErrorEvent.MaxRequestPathLength);

        // The screen lists the newest first, the prune deletes by age.
        builder.HasIndex(item => item.AtUtc);
    }
}

internal sealed class JobRunConfiguration : IEntityTypeConfiguration<JobRun>
{
    public void Configure(EntityTypeBuilder<JobRun> builder)
    {
        builder.ToTable("job_run");
        builder.HasKey(run => run.Name);
        builder.Property(run => run.Name).ValueGeneratedNever().HasMaxLength(JobRun.MaxNameLength);
        builder.Property(run => run.LastRunAtUtc).HasConversion(SqliteConventions.UtcConverter);
        builder.Property(run => run.Message).HasMaxLength(JobRun.MaxMessageLength);
    }
}
