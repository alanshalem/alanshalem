using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Blog.Infrastructure.Persistence.Migrations;

/// <inheritdoc />
public partial class _20261209191356_AddPostReads : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "post_reads",
            columns: table => new
            {
                PostId = table.Column<Guid>(type: "TEXT", nullable: false),
                Day = table.Column<DateOnly>(type: "TEXT", nullable: false),
                Reads = table.Column<int>(type: "INTEGER", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_post_reads", x => new { x.PostId, x.Day });
                table.ForeignKey(
                    name: "FK_post_reads_posts_PostId",
                    column: x => x.PostId,
                    principalTable: "posts",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_post_reads_Day",
            table: "post_reads",
            column: "Day");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "post_reads");
    }
}
