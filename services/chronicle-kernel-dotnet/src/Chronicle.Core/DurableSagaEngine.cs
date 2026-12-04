using System.Collections.Concurrent;

namespace Chronicle.Core;

public sealed class WorkerCrashSimulatedException(int stepIndex, string stepName)
    : Exception($"Simulated worker SIGKILL at step #{stepIndex} ({stepName})");

/// <summary>
/// Temporal-style Durable Execution & LIFO Saga Compensation engine.
/// Replays completed activities from ImmutableEventLog with zero duplicate side effects.
/// </summary>
public sealed class DurableSagaEngine
{
    public static readonly string[] StepOrder =
    [
        "ReserveFunds",
        "FraudScore",
        "DebitLedger",
        "LockInventory",
        "PublishOutbox",
        "EmitReceipt"
    ];

    private readonly ImmutableEventLog _log;
    private readonly ConcurrentDictionary<string, LedgerAccount> _accounts = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, int> _sideEffectCounter = new(StringComparer.Ordinal);
    private readonly object _ledgerLock = new();

    public DurableSagaEngine(ImmutableEventLog log)
    {
        _log = log;
        SeedAccount("ACC-CONCUNG-01", "Con Cung Retail Treasury", 250_000_00L);
        SeedAccount("ACC-US-CLIENT-02", "Enterprise SaaS Escrow", 120_000_00L);
    }

    public void SeedAccount(string accountId, string ownerName, long balanceCents)
    {
        _accounts[accountId] = new LedgerAccount(accountId, ownerName, balanceCents, 0, 1);
    }

    public LedgerAccount GetAccount(string accountId) =>
        _accounts.TryGetValue(accountId, out var acc)
            ? acc
            : throw new KeyNotFoundException($"Account '{accountId}' not found.");

    public SagaExecutionResult ExecuteOrReplay(SettlementRequest request)
    {
        if (request.AmountCents <= 0)
        {
            throw new ArgumentOutOfRangeException(nameof(request), "AmountCents must be positive.");
        }

        if (!_accounts.ContainsKey(request.AccountId))
        {
            SeedAccount(request.AccountId, "Ad-hoc Client Account", 100_000_00L);
        }

        var existingEvents = _log.GetWorkflowEvents(request.WorkflowId);
        var completedStepNames = new HashSet<string>(
            existingEvents
                .Where(e => e.EventType == "ActivityCompleted")
                .Select(e => e.StepName),
            StringComparer.Ordinal);

        var executedLive = 0;
        var replayedCount = 0;
        var compensationsExecuted = 0;
        var compensationStack = new Stack<string>();

        _log.Append(
            request.WorkflowId,
            completedStepNames.Count > 0 ? "WorkflowReplayStarted" : "WorkflowStarted",
            "Orchestrator",
            completedStepNames.Count > 0 ? "REPLAYING" : "RUNNING",
            $"{request.WorkflowId}:start:{existingEvents.Count}",
            $"{{\"accountId\":\"{request.AccountId}\",\"amountCents\":{request.AmountCents}}}");

        for (var i = 0; i < StepOrder.Length; i++)
        {
            var stepNumber = i + 1;
            var stepName = StepOrder[i];
            var stepKey = $"{request.WorkflowId}:step:{stepName}";

            // Deterministic replay: already persisted in event log -> skip live side effect!
            if (completedStepNames.Contains(stepName))
            {
                replayedCount++;
                if (stepName is "ReserveFunds" or "DebitLedger" or "LockInventory")
                {
                    compensationStack.Push(stepName);
                }
                continue;
            }

            if (request.CrashAtStep == stepNumber)
            {
                _log.Append(
                    request.WorkflowId,
                    "WorkerCrashed",
                    stepName,
                    "CRASHED",
                    $"{request.WorkflowId}:crash:{stepName}:{existingEvents.Count}",
                    $"{{\"signal\":\"SIGKILL\",\"step\":{stepNumber}}}");

                return BuildResult(
                    request,
                    WorkflowStatus.Crashed,
                    executedLive,
                    replayedCount,
                    compensationsExecuted);
            }

            if (request.PoisonFaultAtStep == stepNumber)
            {
                _log.Append(
                    request.WorkflowId,
                    "ActivityFailed",
                    stepName,
                    "POISON_FAULT",
                    $"{request.WorkflowId}:fault:{stepName}",
                    $"{{\"reason\":\"Non-retryable downstream invariant breach\",\"step\":{stepNumber}}}");

                // Unwind committed steps in strict LIFO order
                while (compensationStack.Count > 0)
                {
                    var undoStep = compensationStack.Pop();
                    ExecuteCompensation(request, undoStep);
                    compensationsExecuted++;
                }

                var failOutbox = new OutboxMessage(
                    MessageId: $"OUT-{request.WorkflowId}-COMPENSATED",
                    AggregateId: request.WorkflowId,
                    Topic: "settlement.compensated",
                    PayloadJson: $"{{\"workflowId\":\"{request.WorkflowId}\",\"rolledBackSteps\":{compensationsExecuted}}}",
                    State: OutboxState.Pending,
                    Attempts: 0,
                    LastError: null,
                    CreatedUtcTicks: DateTimeOffset.UtcNow.UtcTicks,
                    DispatchedUtcTicks: null);

                _log.Append(
                    request.WorkflowId,
                    "WorkflowCompensated",
                    "Orchestrator",
                    "COMPENSATED",
                    $"{request.WorkflowId}:compensated",
                    $"{{\"compensations\":{compensationsExecuted}}}",
                    atomicOutbox: failOutbox);

                return BuildResult(
                    request,
                    WorkflowStatus.Compensated,
                    executedLive,
                    replayedCount,
                    compensationsExecuted);
            }

            var outbox = ExecuteForwardActivity(request, stepName);
            executedLive++;
            if (stepName is "ReserveFunds" or "DebitLedger" or "LockInventory")
            {
                compensationStack.Push(stepName);
            }

            _log.Append(
                request.WorkflowId,
                "ActivityCompleted",
                stepName,
                "COMMITTED",
                stepKey,
                $"{{\"accountId\":\"{request.AccountId}\",\"amountCents\":{request.AmountCents},\"step\":{stepNumber}}}",
                atomicOutbox: outbox);
        }

        _log.Append(
            request.WorkflowId,
            "WorkflowCompleted",
            "Orchestrator",
            "COMPLETED",
            $"{request.WorkflowId}:completed",
            $"{{\"merchantId\":\"{request.MerchantId}\",\"amountCents\":{request.AmountCents}}}");

        return BuildResult(
            request,
            WorkflowStatus.Completed,
            executedLive,
            replayedCount,
            compensationsExecuted);
    }

    private OutboxMessage? ExecuteForwardActivity(SettlementRequest request, string stepName)
    {
        _sideEffectCounter.AddOrUpdate(request.WorkflowId, 1, (_, c) => c + 1);

        lock (_ledgerLock)
        {
            var acc = _accounts[request.AccountId];
            switch (stepName)
            {
                case "ReserveFunds":
                    if (acc.BalanceCents - acc.ReservedCents < request.AmountCents)
                    {
                        throw new InvalidOperationException("Insufficient available balance.");
                    }
                    _accounts[request.AccountId] = acc with
                    {
                        ReservedCents = acc.ReservedCents + request.AmountCents,
                        RowVersion = acc.RowVersion + 1
                    };
                    return null;

                case "DebitLedger":
                    _accounts[request.AccountId] = acc with
                    {
                        BalanceCents = acc.BalanceCents - request.AmountCents,
                        ReservedCents = Math.Max(0, acc.ReservedCents - request.AmountCents),
                        RowVersion = acc.RowVersion + 1
                    };
                    return null;

                case "PublishOutbox":
                    return new OutboxMessage(
                        MessageId: $"OUT-{request.WorkflowId}-SETTLED",
                        AggregateId: request.WorkflowId,
                        Topic: "settlement.committed",
                        PayloadJson: $"{{\"workflowId\":\"{request.WorkflowId}\",\"merchantId\":\"{request.MerchantId}\",\"amountCents\":{request.AmountCents}}}",
                        State: OutboxState.Pending,
                        Attempts: 0,
                        LastError: null,
                        CreatedUtcTicks: DateTimeOffset.UtcNow.UtcTicks,
                        DispatchedUtcTicks: null);

                default:
                    return null;
            }
        }
    }

    private void ExecuteCompensation(SettlementRequest request, string forwardStepName)
    {
        lock (_ledgerLock)
        {
            var acc = _accounts[request.AccountId];
            string compName;
            switch (forwardStepName)
            {
                case "LockInventory":
                    compName = "ReleaseInventory";
                    break;
                case "DebitLedger":
                    compName = "RefundLedger";
                    _accounts[request.AccountId] = acc with
                    {
                        BalanceCents = acc.BalanceCents + request.AmountCents,
                        ReservedCents = acc.ReservedCents + request.AmountCents,
                        RowVersion = acc.RowVersion + 1
                    };
                    break;
                case "ReserveFunds":
                    compName = "ReleaseFunds";
                    _accounts[request.AccountId] = acc with
                    {
                        ReservedCents = Math.Max(0, acc.ReservedCents - request.AmountCents),
                        RowVersion = acc.RowVersion + 1
                    };
                    break;
                default:
                    compName = $"Undo_{forwardStepName}";
                    break;
            }

            _log.Append(
                request.WorkflowId,
                "CompensationCompleted",
                compName,
                "ROLLED_BACK",
                $"{request.WorkflowId}:comp:{compName}",
                $"{{\"compensatedStep\":\"{forwardStepName}\",\"amountCents\":{request.AmountCents}}}");
        }
    }

    private SagaExecutionResult BuildResult(
        SettlementRequest request,
        WorkflowStatus status,
        int live,
        int replayed,
        int compensations)
    {
        var acc = GetAccount(request.AccountId);
        return new SagaExecutionResult(
            WorkflowId: request.WorkflowId,
            FinalStatus: status,
            StepsExecutedLive: live,
            StepsReplayedFromLog: replayed,
            CompensationsExecuted: compensations,
            SideEffectCount: _sideEffectCounter.GetValueOrDefault(request.WorkflowId),
            HashChainValid: _log.VerifyHashChain(),
            FinalBalanceCents: acc.BalanceCents,
            FinalReservedCents: acc.ReservedCents,
            Events: _log.GetWorkflowEvents(request.WorkflowId),
            OutboxMessages: _log.GetOutboxMessages(request.WorkflowId));
    }
}
