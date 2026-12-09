using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Blog.Domain;

namespace Blog.Infrastructure.Persistence;

internal sealed class AuditEntryConfiguration : IEntityTypeConfiguration<AuditEntry>
{
    public void Configure(EntityTypeBuilder<AuditEntry> builder)
    {
        builder.ToTable("audit_log");
        builder.HasKey(entry => entry.Id);
        builder.Property(entry => entry.Id).ValueGeneratedNever();
        builder.Property(entry => entry.AtUtc).HasConversion(SqliteConventions.UtcConverter);
        builder.Property(entry => entry.Actor).HasMaxLength(AuditEntry.MaxActorLength);
        builder.Property(entry => entry.Action).IsRequired().HasMaxLength(AuditEntry.MaxActionLength);
        builder.Property(entry => entry.Target).HasMaxLength(AuditEntry.MaxTargetLength);
        builder.Property(entry => entry.Outcome).HasConversion<string>().HasMaxLength(20);
        builder.Property(entry => entry.IpAddress).HasMaxLength(AuditEntry.MaxIpLength);
        builder.Property(entry => entry.Details).HasMaxLength(AuditEntry.MaxDetailsLength);

        // The viewer lists newest first and filters by day and by action.
        builder.HasIndex(entry => entry.AtUtc);
        builder.HasIndex(entry => entry.Action);
    }
}
