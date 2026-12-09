using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Blog.Infrastructure.Persistence.Migrations;

/// <inheritdoc />
public partial class _20261209191339_AddAuditLog : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "audit_log",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "TEXT", nullable: false),
                AtUtc = table.Column<DateTime>(type: "TEXT", nullable: false),
                Actor = table.Column<string>(type: "TEXT", maxLength: 40, nullable: true),
                Action = table.Column<string>(type: "TEXT", maxLength: 80, nullable: false),
                Target = table.Column<string>(type: "TEXT", maxLength: 200, nullable: true),
                Outcome = table.Column<string>(type: "TEXT", maxLength: 20, nullable: false),
                IpAddress = table.Column<string>(type: "TEXT", maxLength: 64, nullable: true),
                Details = table.Column<string>(type: "TEXT", maxLength: 4000, nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_audit_log", x => x.Id);
            });

        migrationBuilder.CreateIndex(
            name: "IX_audit_log_Action",
            table: "audit_log",
            column: "Action");

        migrationBuilder.CreateIndex(
            name: "IX_audit_log_AtUtc",
            table: "audit_log",
            column: "AtUtc");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "audit_log");
    }
}
