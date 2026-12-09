namespace Blog.Domain;

/// <summary>
/// The keys of the message catalog (<see cref="MessageCatalog"/>). They are part of the API contract: they travel as
/// "code" in every error, so the admin decides by the key and not by the text. A published key is never renamed.
/// Shape: area.name (area in lowercase, name in camelCase).
/// </summary>
public static class MessageKeys
{
    // ----- Titles of the error responses (problem details), one per HTTP status -----
    public const string ProblemBadRequest = "problem.badRequest";
    public const string ProblemUnauthorized = "problem.unauthorized";
    public const string ProblemForbidden = "problem.forbidden";
    public const string ProblemNotFound = "problem.notFound";
    public const string ProblemMethodNotAllowed = "problem.methodNotAllowed";
    public const string ProblemConflict = "problem.conflict";
    public const string ProblemPayloadTooLarge = "problem.payloadTooLarge";
    public const string ProblemUnsupportedMediaType = "problem.unsupportedMediaType";
    public const string ProblemTooManyRequests = "problem.tooManyRequests";
    public const string ProblemInternalError = "problem.internalError";
    public const string ProblemUnavailable = "problem.unavailable";

    // ----- Paging, audit log, system, publishing, reads, export -----
    public const string PagingOutOfRange = "paging.outOfRange";
    public const string AuditInvalidOutcome = "audit.invalidOutcome";
    public const string AuditInvalidDate = "audit.invalidDate";
    public const string AuditInvalidAction = "audit.invalidAction";
    public const string HealthInvalidLevel = "health.invalidLevel";
    public const string PublishBuilderUnavailable = "publish.builderUnavailable";
    public const string ReadsInvalidRange = "reads.invalidRange";
    public const string ExportAuditUnavailable = "export.auditUnavailable";

    // ----- Languages -----
    public const string LanguageInvalid = "language.invalid";
    public const string LanguageSpanish = "language.spanish";
    public const string LanguageEnglish = "language.english";

    // ----- Posts -----
    public const string PostTitleRequired = "post.titleRequired";
    public const string PostTitleTooLong = "post.titleTooLong";
    public const string PostSlugInvalid = "post.slugInvalid";
    public const string PostSummaryTooLong = "post.summaryTooLong";
    public const string PostBodyTooLong = "post.bodyTooLong";
    public const string PostTooManyTags = "post.tooManyTags";
    public const string PostTagTooLong = "post.tagTooLong";
    public const string PostCoverUrlTooLong = "post.coverUrlTooLong";
    public const string PostCoverUrlInvalid = "post.coverUrlInvalid";
    public const string PostCoverAltTooLong = "post.coverAltTooLong";
    public const string PostAlreadyInLanguage = "post.alreadyInLanguage";
    public const string PostLanguageImmutable = "post.languageImmutable";
    public const string PostTranslationExists = "post.translationExists";
    public const string PostSlugTaken = "post.slugTaken";
    public const string PostSaveConflict = "post.saveConflict";
    public const string PostNotFound = "post.notFound";
    public const string PostRevisionNotFound = "post.revisionNotFound";
    public const string PostScheduleAlreadyPublished = "post.scheduleAlreadyPublished";
    public const string PostScheduleInPast = "post.scheduleInPast";
    public const string PostPublishAtRequired = "post.publishAtRequired";
    public const string PostPublishAtInvalid = "post.publishAtInvalid";

    // ----- Site settings -----
    public const string SettingsNameRequired = "settings.nameRequired";
    public const string SettingsNameTooLong = "settings.nameTooLong";
    public const string SettingsTaglineTooLong = "settings.taglineTooLong";
    public const string SettingsBioTooLong = "settings.bioTooLong";
    public const string SettingsEmailTooLong = "settings.emailTooLong";
    public const string SettingsEmailInvalid = "settings.emailInvalid";
    public const string SettingsLinkTooLong = "settings.linkTooLong";
    public const string SettingsLinkInvalid = "settings.linkInvalid";
    public const string SettingsTaglineEnTooLong = "settings.taglineEnTooLong";
    public const string SettingsBioEnTooLong = "settings.bioEnTooLong";
    public const string SettingsSaveConflict = "settings.saveConflict";

    // ----- Hero (home page gallery and its size rule) -----
    public const string HeroGuide = "hero.guide";
    public const string HeroNotLandscape = "hero.notLandscape";
    public const string HeroTooSmall = "hero.tooSmall";
    public const string HeroLowResolution = "hero.lowResolution";
    public const string HeroAltRequired = "hero.altRequired";
    public const string HeroAltTooLong = "hero.altTooLong";
    public const string HeroCreditTooLong = "hero.creditTooLong";
    public const string HeroAltEnTooLong = "hero.altEnTooLong";
    public const string HeroVideoProcessing = "hero.videoProcessing";
    public const string HeroVideoFailed = "hero.videoFailed";
    public const string HeroImageNotFound = "hero.imageNotFound";
    public const string HeroVideoNotFound = "hero.videoNotFound";
    public const string HeroSourceRequired = "hero.sourceRequired";
    public const string HeroItemNotFound = "hero.itemNotFound";

    // ----- Images -----
    public const string MediaTooLarge = "media.tooLarge";
    public const string MediaUnsupportedFormat = "media.unsupportedFormat";
    /// <summary>A known image format the server cannot decode ({format}: "HEIC", "BMP"…).</summary>
    public const string MediaFormatNotDecodable = "media.formatNotDecodable";
    public const string MediaUnreadable = "media.unreadable";
    public const string MediaTooManyPixels = "media.tooManyPixels";
    public const string MediaUploadConflict = "media.uploadConflict";

    // ----- Videos -----
    public const string VideoTooLarge = "video.tooLarge";
    public const string VideoUnsupportedFormat = "video.unsupportedFormat";
    public const string VideoUnreadable = "video.unreadable";
    public const string VideoNotFound = "video.notFound";
    public const string VideoUploadConflict = "video.uploadConflict";
    public const string VideoInvalidNumber = "video.invalidNumber";
    public const string VideoFieldTrimStart = "video.field.trimStart";
    public const string VideoFieldTrimEnd = "video.field.trimEnd";
    public const string VideoFieldFadeSeconds = "video.field.fadeSeconds";
    public const string VideoInvalidFade = "video.invalidFade";
    public const string VideoTrimStartNegative = "video.trimStartNegative";
    public const string VideoTrimEndBeforeStart = "video.trimEndBeforeStart";
    public const string VideoTrimEndPastVideo = "video.trimEndPastVideo";
    public const string VideoTrimTooLong = "video.trimTooLong";
    public const string VideoTrimTooShort = "video.trimTooShort";
    public const string VideoFadeDurationInvalid = "video.fadeDurationInvalid";
    public const string VideoFadeTooLongForTrim = "video.fadeTooLongForTrim";

    // ----- Why a video failed to process (stored in the database: VideoAsset.Error) -----
    public const string VideoProcessingFailed = "video.processingFailed";
    public const string VideoProcessingTimedOut = "video.processingTimedOut";
    public const string VideoProcessingInterrupted = "video.processingInterrupted";
    public const string VideoProcessingUnexpected = "video.processingUnexpected";
    public const string VideoPosterFailed = "video.posterFailed";
}
