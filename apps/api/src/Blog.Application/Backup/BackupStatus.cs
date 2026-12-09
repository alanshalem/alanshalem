namespace Blog.Application.Backup;

/// <summary>The last backup the host made, as its status file reports it.</summary>
/// <param name="Detail">What the host's script said about it, cut and with anything secret masked.</param>
public sealed record BackupRun(DateTimeOffset? At, bool Ok, long? SizeBytes, string? Detail)
{
    public const int MaxDetailLength = 200;
}

/// <summary>The last copy of the backup sent off the server.</summary>
public sealed record OffsiteCopy(DateTimeOffset? At, bool Ok);

/// <summary>
/// What the backup status file says. <see cref="Available"/> is false when the file is missing (<c>missing</c>: the host
/// has no backup data for this system yet) or is not the agreed format (<c>unreadable</c>), named in <see cref="Reason"/>.
/// </summary>
public sealed record BackupStatus(bool Available, string? Reason, BackupRun? LastBackup, OffsiteCopy? LastOffsite)
{
    public static BackupStatus Missing { get; } = new(false, "missing", null, null);

    public static BackupStatus Unreadable { get; } = new(false, "unreadable", null, null);
}
