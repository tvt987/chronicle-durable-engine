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

[JsonConverter(typeof(JsonStringEnumConverter<MisfirePolicy>))]
public enum MisfirePolicy
{
    SKIP,
    FIRE_ONCE,
    CATCH_UP
}

[JsonConverter(typeof(JsonStringEnumConverter<TimerOutcome>))]
public enum TimerOutcome
{
    Scheduled,
    Sleeping,
    Fired,
    SkippedMisfire,
    ReplayedFromCheckpoint
}

[JsonConverter(typeof(JsonStringEnumConverter<FencingAction>))]
public enum FencingAction
{
    ACQUIRE_LEASE,
    COMMIT_LEDGER,
    SIMULATE_SPLIT_BRAIN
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
public sealed record OutboxDispatchResponse(int Dispatched);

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
public sealed record TimerScheduleReplayRequest(
    string WorkflowId,
    string TimerId,
    string? CronExpression = "*/5 * * * *",
    MisfirePolicy MisfirePolicy = MisfirePolicy.FIRE_ONCE,
    long ScheduledAtUnixSeconds = 1764806400,
    long SleepDurationSeconds = 300,
    long OutageDurationSeconds = 1200,
    long? CurrentTimeUnixSeconds = null,
    bool SimulateSigkillDuringSleep = true,
    int WheelSlots = 64,
    int MaxCatchUpFires = 256);

[ImmutableObject(true)]
public sealed record TimerWheelOccurrence(
    int OccurrenceIndex,
    long ScheduledUnixSeconds,
    int WheelSlot,
    int WheelRound,
    TimerOutcome Outcome,
    string IdempotencyKey);

[ImmutableObject(true)]
public sealed record TimerCheckpointState(
    string WorkflowId,
    string TimerId,
    string? CronExpression,
    long ScheduledAtUnixSeconds,
    long FireAtUnixSeconds,
    int WheelSlot,
    int WheelRound,
    bool Fired,
    long? FiredAtUnixSeconds);

[ImmutableObject(true)]
public sealed record TimerScheduleReplayResult(
    string WorkflowId,
    string TimerId,
    string? CronExpression,
    MisfirePolicy MisfirePolicy,
    int WheelSlots,
    long EvaluatedAtUnixSeconds,
    bool CheckpointPreservedAcrossSigkill,
    int DueOccurrencesCount,
    int FiredCount,
    int SkippedCount,
    int ReplayedFromCheckpointCount,
    int DuplicateFiresPrevented,
    long RemainingSleepSeconds,
    long NextFireUnixSeconds,
    IReadOnlyList<TimerWheelOccurrence> Occurrences,
    bool HashChainValid,
    IReadOnlyList<WorkflowEvent> Events);

[ImmutableObject(true)]
public sealed record RegionReplicationStatus(
    string Region,
    long ReplicatedEpoch,
    int LagMs,
    bool InQuorum,
    string Role);

[ImmutableObject(true)]
public sealed record FencingLeaseTimelineEntry(
    long TimestampUnixMs,
    string WorkerId,
    string Region,
    long EpochToken,
    string EventKind,
    string Outcome,
    string Detail);

[ImmutableObject(true)]
public sealed record PartitionFencingState(
    string PartitionKey,
    long CurrentEpoch,
    long HighestCommittedToken,
    string? LeaderWorkerId,
    string? LeaderRegion,
    long LeaseGrantedAtUnixMs,
    long LeaseExpiresAtUnixMs,
    int TotalCommitsAccepted,
    int ZombieCommitsRejected,
    long CommittedDeltaCents,
    IReadOnlyList<RegionReplicationStatus> Regions);

[ImmutableObject(true)]
public sealed record FencingGuardRequest(
    string PartitionKey,
    string WorkerId,
    string Region = "us-east-1",
    FencingAction Action = FencingAction.COMMIT_LEDGER,
    long? FencingToken = null,
    string? IdempotencyKey = null,
    long AmountCents = 450_000,
    long LeaseTtlMs = 10_000,
    long? NowUnixMs = null,
    string? ZombieWorkerId = null,
    string? ZombieRegion = null);

[ImmutableObject(true)]
public sealed record FencingGuardResult(
    string PartitionKey,
    FencingAction Action,
    bool Accepted,
    int HttpStatus,
    string? ErrorCode,
    string Message,
    long SubmittedToken,
    long CurrentEpoch,
    long HighestCommittedToken,
    string? ActiveLeaderWorkerId,
    string? ActiveLeaderRegion,
    bool QuorumSatisfied,
    int ZombieCommitsRejected,
    long CommittedDeltaCents,
    bool HashChainValid,
    IReadOnlyList<RegionReplicationStatus> RegionReplicationStates,
    IReadOnlyList<FencingLeaseTimelineEntry> LeaseTimeline,
    IReadOnlyList<WorkflowEvent> Events);

[ImmutableObject(true)]
public sealed record HealthStatusResponse(
    string Service,
    string Runtime,
    bool AotSourceGenEnabled,
    int TotalEvents,
    int PendingOutbox,
    bool EventChainIntact,
    string Version = "3.0.0");

[JsonSourceGenerationOptions(
    PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase,
    WriteIndented = false,
    DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(LedgerAccount))]
[JsonSerializable(typeof(WorkflowEvent))]
[JsonSerializable(typeof(OutboxMessage))]
[JsonSerializable(typeof(OutboxDispatchResponse))]
[JsonSerializable(typeof(SettlementRequest))]
[JsonSerializable(typeof(SagaExecutionResult))]
[JsonSerializable(typeof(CachedAccountSnapshot))]
[JsonSerializable(typeof(StampedeBenchmarkResult))]
[JsonSerializable(typeof(TimerScheduleReplayRequest))]
[JsonSerializable(typeof(TimerWheelOccurrence))]
[JsonSerializable(typeof(TimerCheckpointState))]
[JsonSerializable(typeof(TimerScheduleReplayResult))]
[JsonSerializable(typeof(RegionReplicationStatus))]
[JsonSerializable(typeof(FencingLeaseTimelineEntry))]
[JsonSerializable(typeof(PartitionFencingState))]
[JsonSerializable(typeof(FencingGuardRequest))]
[JsonSerializable(typeof(FencingGuardResult))]
[JsonSerializable(typeof(HealthStatusResponse))]
[JsonSerializable(typeof(IReadOnlyList<WorkflowEvent>))]
[JsonSerializable(typeof(IReadOnlyList<OutboxMessage>))]
[JsonSerializable(typeof(IReadOnlyList<TimerWheelOccurrence>))]
[JsonSerializable(typeof(IReadOnlyList<TimerCheckpointState>))]
[JsonSerializable(typeof(IReadOnlyList<RegionReplicationStatus>))]
[JsonSerializable(typeof(IReadOnlyList<FencingLeaseTimelineEntry>))]
public sealed partial class ChronicleJsonContext : JsonSerializerContext;
