using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Blog.Application.Health;

namespace Blog.Tests.Http;

/// <summary>The backup card and the health panel: read only, admin only, honest about a file that is missing or broken.</summary>
[Collection(ApiCollection.Name)]
public sealed class SystemHttpTests(ApiFactory api)
{
    private static string Now => DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'");

    [Theory]
    [InlineData("/api/admin/system/backup")]
    [InlineData("/api/admin/system/health")]
    public async Task The_system_routes_need_a_session(string url)
    {
        using var client = api.CreateHttpsClient();

        using var response = await client.GetAsync(url);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task A_missing_status_file_is_a_200_that_says_missing()
    {
        File.Delete(api.BackupStatusFile);
        var admin = await api.AdminClientAsync();

        var backup = await admin.GetFromJsonAsync<JsonElement>("/api/admin/system/backup");

        Assert.False(backup.GetProperty("available").GetBoolean());
        Assert.Equal("missing", backup.GetProperty("reason").GetString());
    }

    [Fact]
    public async Task The_status_file_the_host_writes_is_shown_and_a_broken_one_is_unreadable()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(api.BackupStatusFile)!);
        await File.WriteAllTextAsync(
            api.BackupStatusFile,
            $$$"""{"system":"blog","last_backup":{"at":"{{{Now}}}","ok":true,"size_bytes":2048,"detail":"ok"},"last_offsite":{"at":"{{{Now}}}","ok":false}}""");
        var admin = await api.AdminClientAsync();

        var backup = await admin.GetFromJsonAsync<JsonElement>("/api/admin/system/backup");

        Assert.True(backup.GetProperty("available").GetBoolean());
        Assert.True(backup.GetProperty("lastBackup").GetProperty("ok").GetBoolean());
        Assert.Equal(2048, backup.GetProperty("lastBackup").GetProperty("sizeBytes").GetInt64());
        Assert.False(backup.GetProperty("lastOffsite").GetProperty("ok").GetBoolean());

        await File.WriteAllTextAsync(api.BackupStatusFile, "{ not json");
        var broken = await admin.GetFromJsonAsync<JsonElement>("/api/admin/system/backup");
        Assert.False(broken.GetProperty("available").GetBoolean());
        Assert.Equal("unreadable", broken.GetProperty("reason").GetString());
        File.Delete(api.BackupStatusFile);
    }

    [Fact]
    public async Task The_health_lists_every_job_and_filters_by_level()
    {
        var admin = await api.AdminClientAsync();

        var health = await admin.GetFromJsonAsync<JsonElement>("/api/admin/system/health");
        var jobs = health.GetProperty("jobs").EnumerateArray().Select(job => job.GetProperty("name").GetString()).ToList();
        Assert.Equal(BackgroundJobs.All.Select(job => job.Name), jobs);

        using var error = await admin.GetAsync("/api/admin/system/health?level=error");
        using var warning = await admin.GetAsync("/api/admin/system/health?level=warning");
        using var invalid = await admin.GetAsync("/api/admin/system/health?level=fatal");
        Assert.Equal(HttpStatusCode.OK, error.StatusCode);
        Assert.Equal(HttpStatusCode.OK, warning.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal("health.invalidLevel", (await invalid.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString());
    }
}
