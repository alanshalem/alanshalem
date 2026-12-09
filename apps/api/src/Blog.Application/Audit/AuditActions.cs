namespace Blog.Application.Audit;

/// <summary>
/// The closed list of action keys the audit log stores. They are stored and the viewer translates each one into a
/// sentence, so a published key is never renamed, only added. The prefix before the first dot is the group the viewer
/// filters by (<c>posts.</c>, <c>auth.</c>, ...). <see cref="All"/> lets a test catch a typo in an endpoint instead of
/// storing it.
/// </summary>
public static class AuditActions
{
    // ----- Sessions -----
    public const string AuthLoginSucceeded = "auth.login.succeeded";
    public const string AuthLoginFailed = "auth.login.failed";
    public const string AuthLogout = "auth.logout";

    // ----- Posts -----
    public const string PostsCreate = "posts.create";
    public const string PostsUpdate = "posts.update";
    public const string PostsPublish = "posts.publish";
    public const string PostsUnpublish = "posts.unpublish";
    public const string PostsTranslate = "posts.translate";
    public const string PostsDelete = "posts.delete";
    public const string PostsRestore = "posts.restore";
    public const string PostsSchedule = "posts.schedule";
    public const string PostsUnschedule = "posts.unschedule";

    // ----- Site -----
    public const string SettingsUpdate = "settings.update";
    public const string HeroCreate = "hero.create";
    public const string HeroUpdate = "hero.update";
    public const string HeroDelete = "hero.delete";
    public const string MediaUpload = "media.upload";
    public const string MediaUploadVideo = "media.upload-video";

    // ----- Publishing -----
    public const string PublishRequest = "publish.request";

    // ----- Exports -----

    /// <summary>The posts were downloaded as Markdown.</summary>
    public const string ExportsDownload = "exports.download";

    /// <summary>Every key, so a typo in an endpoint is caught by a test.</summary>
    public static readonly IReadOnlyList<string> All =
    [
        AuthLoginSucceeded, AuthLoginFailed, AuthLogout,
        PostsCreate, PostsUpdate, PostsPublish, PostsUnpublish, PostsTranslate, PostsDelete, PostsRestore, PostsSchedule, PostsUnschedule,
        SettingsUpdate, HeroCreate, HeroUpdate, HeroDelete, MediaUpload, MediaUploadVideo,
        PublishRequest, ExportsDownload,
    ];
}
