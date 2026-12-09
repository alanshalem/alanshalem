using Blog.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Blog.Infrastructure.Persistence;

internal sealed class PostReadConfiguration : IEntityTypeConfiguration<PostRead>
{
    public void Configure(EntityTypeBuilder<PostRead> builder)
    {
        builder.ToTable("post_reads");
        builder.HasKey(read => new { read.PostId, read.Day });
        builder.Property(read => read.PostId).ValueGeneratedNever();
        builder.Property(read => read.Day).ValueGeneratedNever();

        // A deleted post takes its counts with it.
        builder.HasOne<Post>().WithMany().HasForeignKey(read => read.PostId).OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(read => read.Day);
    }
}
