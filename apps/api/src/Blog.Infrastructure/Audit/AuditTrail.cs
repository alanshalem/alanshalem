using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Blog.Application.Abstractions;
using Blog.Application.Audit;
using Blog.Domain;
using Blog.Infrastructure.Persistence;

namespace Blog.Infrastructure.Audit;

/// <summary>
/// What the request's <c>DbContext</c> asks the audit trail while it saves: the line to add to the very same save (one
/// transaction), and whether that save worked.
/// </summary>
public interface IAuditPending
{
    /// <summary>The line of the request, once, if it has one waiting; null otherwise.</summary>
    AuditEntry? TakeForSave();

    /// <summary>The save that carried the line worked: nothing is left to write.</summary>
    void Saved();

    /// <summary>The save that carried the line failed (nothing was stored): the line is waiting again.</summary>
    void NotSaved();
}

/// <summary>
/// The audit trail of one request (scoped). A line travels in the first save of the request that writes anything
/// (<see cref="IAuditPending"/>, called by <see cref="BlogDbContext"/>): same transaction as the change. A request
/// that stored nothing gets its line from <see cref="CompleteAsync"/>, on a <c>DbContext</c> of its own: the request's
/// one may hold the half-saved changes of the very action that failed, and saving through it would lose the record of
/// the failure along with them. Writing never throws: a broken audit write is logged and the answer goes out as it was.
/// </summary>
internal sealed class AuditTrail(IServiceScopeFactory scopes, IClock clock, ILogger<AuditTrail> logger) : IAuditTrail, IAuditPending
{
    private enum State
    {
        None,
        Waiting,
        InFlight,
        Written,
    }

    private AuditRecord? _record;
    private State _state = State.None;

    public void Begin(AuditRecord record)
    {
        _record = record;
        _state = State.Waiting;
    }

    public void AddDetail(string key, object? value)
    {
        if (_record is not null && _state != State.Written)
        {
            _record.Details[key] = value;
        }
    }

    public AuditEntry? TakeForSave()
    {
        if (_state != State.Waiting || _record is null)
        {
            return null;
        }

        _state = State.InFlight;
        return _record.ToEntry(clock.UtcNow, AuditOutcome.Succeeded);
    }

    public void Saved() => _state = State.Written;

    public void NotSaved() => _state = State.Waiting;

    public async Task CompleteAsync(int statusCode, CancellationToken cancellationToken)
    {
        if (_record is null || _state == State.Written)
        {
            return;
        }

        var outcome = statusCode switch
        {
            < 400 => AuditOutcome.Succeeded,
            < 500 => AuditOutcome.Rejected,
            _ => AuditOutcome.Failed,
        };
        if (outcome != AuditOutcome.Succeeded)
        {
            _record.Details["status"] = statusCode;
        }

        if (await RecordAsync(_record, outcome, cancellationToken))
        {
            _state = State.Written;
        }
    }

    public async Task<bool> RecordAsync(AuditRecord record, AuditOutcome outcome, CancellationToken cancellationToken)
    {
        try
        {
            var entry = record.ToEntry(clock.UtcNow, outcome);
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<BlogDbContext>();
            db.AuditEntries.Add(entry);

            // Never the request's token: a client that hangs up after the action ran must not take the record with it.
            await db.SaveChangesAsync(CancellationToken.None);
            return true;
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Could not write the audit line of {Action}.", record.Action);
            return false;
        }
    }
}
