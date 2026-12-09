using Blog.Application.Abstractions;
using Blog.Application.Publish;

namespace Blog.Infrastructure.Build;

/// <summary>
/// The API's last request to the builder, in memory: the status screen compares it with the builder's history, so it
/// can say "publishing" while a request waits for its build and "failed" when the builder never got it. A restart forgets
/// it, which is right: the builder's own history is what outlives it.
/// </summary>
internal sealed class BuildRequestLog : IBuildRequestLog
{
    private volatile BuildRequest? _last;

    public BuildRequest? Last => _last;

    public void Record(BuildRequest request) => _last = request;
}
