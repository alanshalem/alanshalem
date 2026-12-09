using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Blog.Application.Backup;
using Blog.Infrastructure.Backup;

namespace Blog.Tests;

/// <summary>
/// The backup card's source: the small JSON file the host's backup scripts write
/// (<c>{"system":"blog","last_backup":{"at","ok","size_bytes","detail"},"last_offsite":{"at","ok"}}</c>), mounted
/// read-only into the API. The same format and the same reader as ting's and cking's. A missing file is "no backup data
/// yet", anything that is not the agreed JSON is "unreadable", never a backup, and reading never throws.
/// </summary>
public sealed class BackupStatusReaderTests : IDisposable
{
    private readonly string _directory = Path.Combine(Path.GetTempPath(), "blog-backup-status-" + Guid.NewGuid().ToString("N"));

    public BackupStatusReaderTests() => Directory.CreateDirectory(_directory);

    public void Dispose() => Directory.Delete(_directory, recursive: true);

    private const string Good = """
        {"system":"blog",
         "last_backup":{"at":"2026-12-08T03:10:00Z","ok":true,"size_bytes":1048576,"detail":"sqlite + keys + uploads"},
         "last_offsite":{"at":"2026-12-08T03:40:00Z","ok":false}}
        """;

    [Fact]
    public async Task A_valid_file_is_the_last_backup_and_the_last_copy_off_the_server()
    {
        var status = await ReadAsync(Good);

        Assert.True(status.Available);
        Assert.Null(status.Reason);
        Assert.Equal(new DateTimeOffset(2026, 12, 8, 3, 10, 0, TimeSpan.Zero), status.LastBackup!.At);
        Assert.True(status.LastBackup.Ok);
        Assert.Equal(1_048_576, status.LastBackup.SizeBytes);
        Assert.Equal("sqlite + keys + uploads", status.LastBackup.Detail);
        Assert.Equal(new DateTimeOffset(2026, 12, 8, 3, 40, 0, TimeSpan.Zero), status.LastOffsite!.At);
        Assert.False(status.LastOffsite.Ok);
    }

    [Fact]
    public async Task Only_the_backup_is_required_and_a_date_without_a_zone_is_utc()
    {
        var status = await ReadAsync("""{"last_backup":{"at":"2026-12-08T03:10:00","ok":false}}""");

        Assert.True(status.Available);
        Assert.Equal(TimeSpan.Zero, status.LastBackup!.At!.Value.Offset);
        Assert.Equal(new DateTime(2026, 12, 8, 3, 10, 0), status.LastBackup.At.Value.DateTime);
        Assert.False(status.LastBackup.Ok);
        Assert.Null(status.LastBackup.SizeBytes);
        Assert.Null(status.LastBackup.Detail);
        Assert.Null(status.LastOffsite);
    }

    [Fact]
    public async Task A_missing_file_or_no_path_means_no_backup_data_yet()
    {
        Assert.Equal(BackupStatus.Missing, await Reader(Path.Combine(_directory, "nope.json")).ReadAsync());
        Assert.Equal(BackupStatus.Missing, await Reader("").ReadAsync());
        Assert.Equal(BackupStatus.Missing, await Reader("   ").ReadAsync());
        Assert.False(BackupStatus.Missing.Available);
        Assert.Equal("missing", BackupStatus.Missing.Reason);
    }

    [Theory]
    [InlineData("")]
    [InlineData("not json")]
    [InlineData("[]")]
    [InlineData("{}")]
    [InlineData("""{"last_backup":null}""")]
    [InlineData("""{"last_backup":[]}""")]
    [InlineData("""{"last_backup":{"at":"2026-12-08T03:10:00Z"}}""")]
    [InlineData("""{"last_backup":{"at":"2026-12-08T03:10:00Z","ok":"yes"}}""")]
    [InlineData("""{"last_backup":{"at":"yesterday","ok":true}}""")]
    [InlineData("""{"last_backup":{"at":12345,"ok":true}}""")]
    [InlineData("""{"last_backup":{"at":"2026-12-08T03:10:00Z","ok":true,"size_bytes":"big"},"last_offsite":null}""")]
    [InlineData("""{"last_backup":{"at":"2026-12-08T03:10:00Z","ok":true,"size_bytes":-5}}""")]
    [InlineData("""{"last_backup":{"at":"2026-12-08T03:10:00Z","ok":true},"last_offsite":{"at":"nope","ok":true}}""")]
    [InlineData("""{"last_backup":{"at":"2026-12-08T03:10:00Z","ok":true},"last_offsite":{"at":"2026-12-08T03:10:00Z"}}""")]
    public async Task Anything_that_is_not_the_agreed_format_is_unreadable_never_a_backup(string content)
    {
        var status = await ReadAsync(content);

        Assert.Equal(BackupStatus.Unreadable, status);
        Assert.False(status.Available);
        Assert.Equal("unreadable", status.Reason);
        Assert.Null(status.LastBackup);
    }

    [Fact]
    public async Task A_date_in_the_future_is_not_a_backup_but_a_day_of_clock_skew_is_allowed()
    {
        var future = DateTimeOffset.UtcNow.AddYears(1).ToString("O");
        var skew = DateTimeOffset.UtcNow.AddHours(6).ToString("O");

        Assert.Equal(BackupStatus.Unreadable, await ReadAsync("""{"last_backup":{"at":"AT","ok":true}}""".Replace("AT", future, StringComparison.Ordinal)));
        Assert.Equal(
            BackupStatus.Unreadable,
            await ReadAsync("""{"last_backup":{"at":"2026-12-08T03:10:00Z","ok":true},"last_offsite":{"at":"9999-12-31T00:00:00Z","ok":true}}"""));
        Assert.True((await ReadAsync("""{"last_backup":{"at":"AT","ok":true}}""".Replace("AT", skew, StringComparison.Ordinal))).Available);
    }

    [Fact]
    public async Task A_file_much_larger_than_the_agreed_one_is_unreadable()
    {
        var padding = new string(' ', 70 * 1024);

        Assert.Equal(BackupStatus.Unreadable, await ReadAsync(Good + padding));
    }

    [Fact]
    public async Task What_the_host_wrote_in_the_detail_is_cut_and_never_shows_a_secret()
    {
        var detail = "rclone failed: password=hunter2 " + new string('x', 500);

        var status = await ReadAsync("""{"last_backup":{"at":"2026-12-08T03:10:00Z","ok":false,"detail":"DETAIL"}}""".Replace("DETAIL", detail, StringComparison.Ordinal));

        Assert.DoesNotContain("hunter2", status.LastBackup!.Detail, StringComparison.Ordinal);
        Assert.Contains("password=***", status.LastBackup.Detail, StringComparison.Ordinal);
        Assert.True(status.LastBackup.Detail!.Length <= BackupRun.MaxDetailLength);
    }

    [Fact]
    public async Task The_file_is_read_again_on_every_request()
    {
        var path = Path.Combine(_directory, "blog.json");
        var reader = Reader(path);
        Assert.Equal(BackupStatus.Missing, await reader.ReadAsync());

        await File.WriteAllTextAsync(path, Good);
        Assert.True((await reader.ReadAsync()).LastBackup!.Ok);

        await File.WriteAllTextAsync(path, """{"last_backup":{"at":"2026-12-09T03:10:00Z","ok":false}}""");
        Assert.False((await reader.ReadAsync()).LastBackup!.Ok);
    }

    [Fact]
    public async Task A_path_that_is_a_folder_is_no_backup_data_not_an_exception() =>
        Assert.Equal(BackupStatus.Missing, await Reader(_directory).ReadAsync());

    [Fact]
    public void The_default_path_is_the_one_the_hosts_scripts_and_the_compose_mount_use() =>
        Assert.Equal("/run/backup-status/blog.json", new BackupStatusOptions().StatusFile);

    private async Task<BackupStatus> ReadAsync(string content)
    {
        var path = Path.Combine(_directory, Guid.NewGuid().ToString("N") + ".json");
        await File.WriteAllTextAsync(path, content);
        return await Reader(path).ReadAsync();
    }

    private static FileBackupStatusReader Reader(string path) =>
        new(Options.Create(new BackupStatusOptions { StatusFile = path }), NullLogger<FileBackupStatusReader>.Instance);
}
