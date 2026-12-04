using System.ComponentModel;
using System.Text.Json.Serialization;

namespace Chronicle.Core;

public enum WorkflowStatus
{
    Pending,
    Running,
    Crashed,
    Replaying,
    Compensating,
    Completed,
    Compensated,
    Failed
}

public enum OutboxState
{
    Pending,
    Dispatched,
    DeadLettered
}

[ImmutableObject(true)]
public sealed record LedgerAccount(
    string AccountId,
    string OwnerName,
    long BalanceCents,
    long ReservedCents,
    int RowVersion);

[ImmutableObject(true)]
public sealed record WorkflowEvent(
    long SequenceId,
    string WorkflowId,
    string EventType,
    string StepName,
    string Status,
    string IdempotencyKey,
    string PayloadJson,
    string PrevHash,
    string Sha256Hash,
    long UtcTicks);

[ImmutableObject(true)]
public sealed record OutboxMessage(
    string MessageId,
    string AggregateId,
    string Topic,
    string PayloadJson,
    OutboxState State,
    int Attempts,
    string? LastError,
    long CreatedUtcTicks,
    long? DispatchedUtcTicks);

[ImmutableObject(true)]
public sealed record SettlementRequest(
    string WorkflowId,
    string AccountId,
    string MerchantId,
    long AmountCents,
    int? CrashAtStep = null,
    int? PoisonFaultAtStep = null);

[ImmutableObject(true)]
public sealed record SagaExecutionResult(
    string WorkflowId,
    WorkflowStatus FinalStatus,
    int StepsExecutedLive,
    int StepsReplayedFromLog,
    int CompensationsExecuted,
    int SideEffectCount,
    bool HashChainValid,
    long FinalBalanceCents,
    long FinalReservedCents,
    IReadOnlyList<WorkflowEvent> Events,
    IReadOnlyList<OutboxMessage> OutboxMessages);

[ImmutableObject(true)]
public sealed record CachedAccountSnapshot(
    string AccountId,
    long BalanceCents,
    int RowVersion,
    long ComputedAtUtcTicks);

[ImmutableObject(true)]
public sealed record StampedeBenchmarkResult(
    int ConcurrentRequests,
    int NaiveDbHits,
    int HybridCacheDbHits,
    int CoalescedRequests,
    double NaiveP99Ms,
    double HybridP99Ms,
    long EstimatedBytesSaved);

[ImmutableObject(true)]
public sealed record HealthStatusResponse(
    string Service,
    string Runtime,
    bool AotSourceGenEnabled,
    int TotalEvents,
    int PendingOutbox,
    bool EventChainIntact);

[JsonSourceGenerationOptions(
    PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase,
    WriteIndented = false,
    DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(LedgerAccount))]
[JsonSerializable(typeof(WorkflowEvent))]
[JsonSerializable(typeof(OutboxMessage))]
[JsonSerializable(typeof(SettlementRequest))]
[JsonSerializable(typeof(SagaExecutionResult))]
[JsonSerializable(typeof(CachedAccountSnapshot))]
[JsonSerializable(typeof(StampedeBenchmarkResult))]
[JsonSerializable(typeof(HealthStatusResponse))]
[JsonSerializable(typeof(IReadOnlyList<WorkflowEvent>))]
[JsonSerializable(typeof(IReadOnlyList<OutboxMessage>))]
public sealed partial class ChronicleJsonContext : JsonSerializerContext;
