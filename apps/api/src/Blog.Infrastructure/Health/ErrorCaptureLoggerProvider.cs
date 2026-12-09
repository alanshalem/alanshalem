using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Blog.Application.Health;
using Blog.Domain;

namespace Blog.Infrastructure.Health;

/// <summary>
/// Hands every warning and error the API logs to the <see cref="ErrorEventQueue"/>, so the system screen can show it. The
/// other providers (the console, the container logs) keep receiving everything, as before. It only queues: the logging
/// call returns at once, and the database write happens in the background (<see cref="ErrorEventWriter"/>). Nothing is
/// queued while that writer is itself writing (<see cref="ErrorEventQueue.Suppress"/>).
/// </summary>
public sealed class ErrorCaptureLoggerProvider(ErrorEventQueue queue, IHttpContextAccessor? http = null) : ILoggerProvider
{
    public ILogger CreateLogger(string categoryName) => new CapturingLogger(categoryName, queue, http);

    public void Dispose()
    {
    }

    private sealed class CapturingLogger(string category, ErrorEventQueue queue, IHttpContextAccessor? http) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state)
            where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel is >= LogLevel.Warning and < LogLevel.None;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel) || ErrorEventQueue.IsSuppressed)
            {
                return;
            }

            var level = logLevel switch
            {
                LogLevel.Warning => ErrorLevels.Warning,
                LogLevel.Error => ErrorLevels.Error,
                _ => ErrorLevels.Critical,
            };

            // Capturing must never break the call that logs: whatever goes wrong here is lost, not thrown.
            try
            {
                queue.TryEnqueue(ErrorEvents.Create(
                    DateTime.UtcNow, level, category, formatter(state, exception), exception?.ToString(), http?.HttpContext?.Request.Path.Value));
            }
            catch (Exception)
            {
                // Intentionally empty (see above).
            }
        }
    }
}
