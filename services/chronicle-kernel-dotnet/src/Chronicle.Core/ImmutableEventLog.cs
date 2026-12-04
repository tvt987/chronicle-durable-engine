using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Chronicle.Core;

/// <summary>
/// Append-only tamper-evident event store with SHA-256 hash chaining
/// and atomic Transactional Outbox writes.
/// </summary>
public sealed class ImmutableEventLog
{
    public const string GenesisHash = "0000000000000000000000000000000000000000000000000000000000000000";

    private readonly object _gate = new();
    private readonly List<WorkflowEvent> _events = [];
    private readonly List<OutboxMessage> _outbox = [];
    private readonly Dictionary<string, WorkflowEvent> _byIdempotencyKey = new(StringComparer.Ordinal);
    private long _seq;

    public WorkflowEvent Append(
        string workflowId,
        string eventType,
        string stepName,
        string status,
        string idempotencyKey,
        string payloadJson,
        OutboxMessage? atomicOutbox = null)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(workflowId);
        ArgumentException.ThrowIfNullOrWhiteSpace(idempotencyKey);

        lock (_gate)
        {
            if (_byIdempotencyKey.TryGetValue(idempotencyKey, out var existing))
            {
                return existing;
            }

            var prevHash = _events.Count == 0 ? GenesisHash : _events[^1].Sha256Hash;
            var seq = ++_seq;
            var ticks = DateTimeOffset.UtcNow.UtcTicks;
            var hash = ComputeEventHash(seq, workflowId, eventType, stepName, status, idempotencyKey, payloadJson, prevHash, ticks);

            var evt = new WorkflowEvent(
                SequenceId: seq,
                WorkflowId: workflowId,
                EventType: eventType,
                StepName: stepName,
                Status: status,
                IdempotencyKey: idempotencyKey,
                PayloadJson: payloadJson,
                PrevHash: prevHash,
                Sha256Hash: hash,
                UtcTicks: ticks);

            _events.Add(evt);
            _byIdempotencyKey[idempotencyKey] = evt;

            if (atomicOutbox is not null)
            {
                _outbox.Add(atomicOutbox);
            }

            return evt;
        }
    }

    public IReadOnlyList<WorkflowEvent> GetWorkflowEvents(string workflowId)
    {
        lock (_gate)
        {
            return _events.Where(e => string.Equals(e.WorkflowId, workflowId, StringComparison.Ordinal)).ToList();
        }
    }

    public IReadOnlyList<WorkflowEvent> GetAllEvents()
    {
        lock (_gate)
        {
            return _events.ToList();
        }
    }

    public IReadOnlyList<OutboxMessage> GetOutboxMessages(string? aggregateId = null)
    {
        lock (_gate)
        {
            if (string.IsNullOrWhiteSpace(aggregateId))
            {
                return _outbox.ToList();
            }
            return _outbox.Where(m => string.Equals(m.AggregateId, aggregateId, StringComparison.Ordinal)).ToList();
        }
    }

    public int DispatchPendingOutbox(Func<OutboxMessage, bool>? brokerTransport = null)
    {
        var transport = brokerTransport ?? (_ => true);
        var dispatched = 0;

        lock (_gate)
        {
            for (var i = 0; i < _outbox.Count; i++)
            {
                var msg = _outbox[i];
                if (msg.State != OutboxState.Pending)
                {
                    continue;
                }

                var nextAttempt = msg.Attempts + 1;
                if (transport(msg))
                {
                    _outbox[i] = msg with
                    {
                        State = OutboxState.Dispatched,
                        Attempts = nextAttempt,
                        LastError = null,
                        DispatchedUtcTicks = DateTimeOffset.UtcNow.UtcTicks
                    };
                    dispatched++;
                }
                else
                {
                    var dead = nextAttempt >= 3;
                    _outbox[i] = msg with
                    {
                        State = dead ? OutboxState.DeadLettered : OutboxState.Pending,
                        Attempts = nextAttempt,
                        LastError = dead ? "Max retries exhausted; moved to DLQ" : "Transient broker timeout"
                    };
                }
            }
        }

        return dispatched;
    }

    public bool VerifyHashChain()
    {
        lock (_gate)
        {
            return VerifyHashChain(_events);
        }
    }

    public static bool VerifyHashChain(IReadOnlyList<WorkflowEvent> events)
    {
        var expectedPrev = GenesisHash;
        foreach (var evt in events)
        {
            if (!string.Equals(evt.PrevHash, expectedPrev, StringComparison.Ordinal))
            {
                return false;
            }

            var recomputed = ComputeEventHash(
                evt.SequenceId,
                evt.WorkflowId,
                evt.EventType,
                evt.StepName,
                evt.Status,
                evt.IdempotencyKey,
                evt.PayloadJson,
                evt.PrevHash,
                evt.UtcTicks);

            if (!string.Equals(evt.Sha256Hash, recomputed, StringComparison.Ordinal))
            {
                return false;
            }

            expectedPrev = evt.Sha256Hash;
        }
        return true;
    }

    public static string ComputeEventHash(
        long seq,
        string workflowId,
        string eventType,
        string stepName,
        string status,
        string idempotencyKey,
        string payloadJson,
        string prevHash,
        long utcTicks) =>
        ComputeCanonicalEventHash(
            seq,
            workflowId,
            eventType,
            stepName,
            status,
            idempotencyKey,
            payloadJson,
            prevHash,
            utcTicks.ToString(CultureInfo.InvariantCulture));

    /// <summary>
    /// Cross-runtime canonical SHA-256 event hash matching the TypeScript Chronicle Studio
    /// implementation byte-for-byte over UTF-8 canonical fields.
    /// </summary>
    public static string ComputeCanonicalEventHash(
        long seq,
        string workflowId,
        string eventType,
        string stepName,
        string status,
        string idempotencyKey,
        string payloadJson,
        string prevHash,
        string timestampToken)
    {
        var canonical = $"{seq}|{workflowId}|{eventType}|{stepName}|{status}|{idempotencyKey}|{payloadJson}|{prevHash}|{timestampToken}";
        Span<byte> digest = stackalloc byte[32];
        SHA256.HashData(Encoding.UTF8.GetBytes(canonical), digest);
        return Convert.ToHexStringLower(digest);
    }
}
