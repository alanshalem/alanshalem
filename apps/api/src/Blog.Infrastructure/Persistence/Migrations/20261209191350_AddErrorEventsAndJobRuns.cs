using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Blog.Infrastructure.Persistence.Migrations;

/// <inheritdoc />
public partial class _20261209191350_AddErrorEventsAndJobRuns : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "error_event",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "TEXT", nullable: false),
                AtUtc = table.Column<DateTime>(type: "TEXT", nullable: false),
                Level = table.Column<string>(type: "TEXT", maxLength: 10, nullable: false),
                Source = table.Column<string>(type: "TEXT", maxLength: 200, nullable: true),
                Message = table.Column<string>(type: "TEXT", maxLength: 2000, nullable: false),
                Exception = table.Column<string>(type: "TEXT", maxLength: 4000, nullable: true),
                RequestPath = table.Column<string>(type: "TEXT", maxLength: 300, nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_error_event", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "job_run",
            columns: table => new
            {
                Name = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                LastRunAtUtc = table.Column<DateTime>(type: "TEXT", nullable: false),
                Succeeded = table.Column<bool>(type: "INTEGER", nullable: false),
                DurationMs = table.Column<int>(type: "INTEGER", nullable: false),
                Message = table.Column<string>(type: "TEXT", maxLength: 512, nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_job_run", x => x.Name);
            });

        migrationBuilder.CreateIndex(
            name: "IX_error_event_AtUtc",
            table: "error_event",
            column: "AtUtc");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "error_event");

        migrationBuilder.DropTable(
            name: "job_run");
    }
}
