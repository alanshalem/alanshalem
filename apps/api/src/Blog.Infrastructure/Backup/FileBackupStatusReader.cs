using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Blog.Application.Abstractions;
using Blog.Application.Audit;
using Blog.Application.Backup;

namespace Blog.Infrastructure.Backup;

/// <summary>The "Backup" section: where the host's backup status file is mounted.</summary>
public sealed class BackupStatusOptions
{
    public const string Section = "Backup";

    /// <summary>The host's scripts write it; the API container mounts its folder read-only (infra/compose.dokploy.yml).</summary>
    public string StatusFile { get; set; } = "/run/backup-status/blog.json";
}

/// <summary>
/// Reads the backup status file on every request (it is tiny and changes once a day): <c>{"system":"wearemaking",
/// "last_backup":{"at":ISO,"ok":bool,"size_bytes":n,"detail":str},"last_offsite":{"at":ISO,"ok":bool}}</c>, the format
/// every system of the VPS shares. A missing file means the host has no backup data for this system yet; anything that is
/// not the agreed JSON (including a date in the future) is reported as unreadable, never as a backup. It never throws and
/// never writes: the folder is mounted read-only.
/// </summary>
internal sealed class FileBackupStatusReader(IOptions<BackupStatusOptions> options, ILogger<FileBackupStatusReader> logger) : IBackupStatusReader
{
    // The agreed file is a few hundred bytes: anything far larger is not it.
    private const long MaxBytes = 64 * 1024;

    public async Task<BackupStatus> ReadAsync(CancellationToken cancellationToken = default)
    {
        var path = options.Value.StatusFile;
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
        {
            return BackupStatus.Missing;
        }

        try
        {
            if (new FileInfo(path).Length > MaxBytes)
            {
                return BackupStatus.Unreadable;
            }

            await using var stream = File.OpenRead(path);
            using var document = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
            return Parse(document.RootElement);
        }
        catch (Exception exception) when (exception is JsonException or IOException or UnauthorizedAccessException or FormatException
            or KeyNotFoundException or InvalidOperationException)
        {
            logger.LogWarning(exception, "The backup status file {Path} could not be read.", path);
            return BackupStatus.Unreadable;
        }
    }

    private static BackupStatus Parse(JsonElement root)
    {
        if (root.ValueKind != JsonValueKind.Object
            || !root.TryGetProperty("last_backup", out var backup)
            || backup.ValueKind != JsonValueKind.Object)
        {
            return BackupStatus.Unreadable;
        }

        var lastBackup = new BackupRun(
            Date(backup, "at"),
            backup.GetProperty("ok").GetBoolean(),
            backup.TryGetProperty("size_bytes", out var size) && size.ValueKind != JsonValueKind.Null ? Size(size) : null,
            backup.TryGetProperty("detail", out var detail) && detail.ValueKind != JsonValueKind.Null ? Detail(detail.GetString()) : null);

        OffsiteCopy? lastOffsite = null;
        if (root.TryGetProperty("last_offsite", out var offsite) && offsite.ValueKind == JsonValueKind.Object)
        {
            lastOffsite = new OffsiteCopy(Date(offsite, "at"), offsite.GetProperty("ok").GetBoolean());
        }

        return new BackupStatus(true, null, lastBackup, lastOffsite);
    }

    private static long Size(JsonElement size) =>
        size.GetInt64() is var bytes and >= 0 ? bytes : throw new FormatException("size_bytes");

    /// <summary>What the host's script wrote is shown on a screen: masked, and cut to its column.</summary>
    private static string? Detail(string? detail)
    {
        var text = AuditRedactor.RedactText(detail ?? string.Empty);
        return text.Length <= BackupRun.MaxDetailLength ? text : text[..BackupRun.MaxDetailLength];
    }

    /// <summary>An ISO 8601 date not in the future, or null when absent; anything else is a <see cref="FormatException"/>.</summary>
    private static DateTimeOffset? Date(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind == JsonValueKind.Null)
        {
            return null;
        }

        var at = DateTimeOffset.Parse(
            value.GetString() ?? throw new FormatException(name),
            CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal);

        // A backup that happened in the future is not a backup: a day of clock skew is allowed, the year 9999 is not.
        return at > DateTimeOffset.UtcNow.AddDays(1) ? throw new FormatException(name) : at;
    }
}
