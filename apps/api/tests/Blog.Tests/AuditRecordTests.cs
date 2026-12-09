using System.Text.Json;
using Blog.Application.Audit;
using Blog.Domain;

namespace Blog.Tests;

/// <summary>The audit line built from a record: its details are redacted and always fit their column.</summary>
public class AuditRecordTests
{
    [Fact]
    public void Details_that_do_not_fit_their_column_are_replaced_by_a_marker_that_is_still_json()
    {
        var record = new AuditRecord { Action = AuditActions.PostsUpdate };
        record.Details["text"] = new string('x', 5_000);

        var entry = record.ToEntry(DateTime.UtcNow, AuditOutcome.Succeeded);

        using var parsed = JsonDocument.Parse(entry.Details!);
        Assert.True(parsed.RootElement.GetProperty("truncated").GetBoolean());
    }
}
