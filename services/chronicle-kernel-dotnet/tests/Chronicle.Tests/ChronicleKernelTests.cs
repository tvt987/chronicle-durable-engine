using System.Text.Json;
using Chronicle.Core;
using Xunit;

namespace Chronicle.Tests;

public sealed class ChronicleKernelTests
{
    [Fact]
    public void HappyPath_CompletesAllSixSteps_DebitsOnce_AndCreatesPendingOutbox()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);

        var res = engine.ExecuteOrReplay(new SettlementRequest("WF-001", "ACC-CONCUNG-01", "MERCH-700", 50_000_00L));

        Assert.Equal(WorkflowStatus.Completed, res.FinalStatus);
        Assert.Equal(6, res.StepsExecutedLive);
        Assert.Equal(0, res.StepsReplayedFromLog);
        Assert.Equal(0, res.CompensationsExecuted);
        Assert.Equal(6, res.SideEffectCount);
        Assert.True(res.HashChainValid);
        Assert.Equal(200_000_00L, res.FinalBalanceCents);
        Assert.Equal(0L, res.FinalReservedCents);
        Assert.Single(res.OutboxMessages);
        Assert.Equal(OutboxState.Pending, res.OutboxMessages[0].State);
        Assert.Equal("settlement.committed", res.OutboxMessages[0].Topic);
    }

    [Theory]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    [InlineData(5)]
    [InlineData(6)]
    public void WorkerCrashMidFlight_ReplaysCompletedStepsWithZeroDuplicateSideEffects(int crashStep)
    {
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);
        var wfId = $"WF-CRASH-{crashStep}";

        var crashed = engine.ExecuteOrReplay(new SettlementRequest(wfId, "ACC-CONCUNG-01", "MERCH-700", 40_000_00L, CrashAtStep: crashStep));
        Assert.Equal(WorkflowStatus.Crashed, crashed.FinalStatus);
        Assert.Equal(crashStep - 1, crashed.StepsExecutedLive);

        // Reboot worker and replay same workflow ID -> must NOT double-debit!
        var recovered = engine.ExecuteOrReplay(new SettlementRequest(wfId, "ACC-CONCUNG-01", "MERCH-700", 40_000_00L));
        Assert.Equal(WorkflowStatus.Completed, recovered.FinalStatus);
        Assert.Equal(crashStep - 1, recovered.StepsReplayedFromLog);
        Assert.Equal(6 - (crashStep - 1), recovered.StepsExecutedLive);
        Assert.Equal(6, recovered.SideEffectCount);
        Assert.Equal(210_000_00L, recovered.FinalBalanceCents);
        Assert.Equal(0L, recovered.FinalReservedCents);
        Assert.True(recovered.HashChainValid);
    }

    [Fact]
    public void ReplayAlreadyCompletedWorkflow_Is100PercentIdempotent()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);

        var first = engine.ExecuteOrReplay(new SettlementRequest("WF-IDEM-1", "ACC-CONCUNG-01", "MERCH-1", 10_000_00L));
        var second = engine.ExecuteOrReplay(new SettlementRequest("WF-IDEM-1", "ACC-CONCUNG-01", "MERCH-1", 10_000_00L));

        Assert.Equal(WorkflowStatus.Completed, first.FinalStatus);
        Assert.Equal(WorkflowStatus.Completed, second.FinalStatus);
        Assert.Equal(0, second.StepsExecutedLive);
        Assert.Equal(6, second.StepsReplayedFromLog);
        Assert.Equal(6, second.SideEffectCount);
        Assert.Equal(240_000_00L, second.FinalBalanceCents);
    }

    [Fact]
    public void PoisonFaultAtStep5_UnwindsLifoCompensations_RestoresExactBalance()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);

        var res = engine.ExecuteOrReplay(new SettlementRequest("WF-POISON-5", "ACC-CONCUNG-01", "MERCH-99", 75_000_00L, PoisonFaultAtStep: 5));

        Assert.Equal(WorkflowStatus.Compensated, res.FinalStatus);
        Assert.Equal(3, res.CompensationsExecuted);
        Assert.Equal(250_000_00L, res.FinalBalanceCents);
        Assert.Equal(0L, res.FinalReservedCents);
        Assert.True(res.HashChainValid);

        var compSteps = res.Events
            .Where(e => e.EventType == "CompensationCompleted")
            .Select(e => e.StepName)
            .ToArray();
        Assert.Equal(["ReleaseInventory", "RefundLedger", "ReleaseFunds"], compSteps);
        Assert.Contains(res.OutboxMessages, m => m.Topic == "settlement.compensated");
    }

    [Fact]
    public void PoisonFaultAtStep4_AfterCrashAtStep3_ReplaysThenCompensatesLifo()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);

        var crashed = engine.ExecuteOrReplay(new SettlementRequest("WF-MIX-1", "ACC-CONCUNG-01", "MERCH-X", 30_000_00L, CrashAtStep: 3));
        Assert.Equal(WorkflowStatus.Crashed, crashed.FinalStatus);

        var compensated = engine.ExecuteOrReplay(new SettlementRequest("WF-MIX-1", "ACC-CONCUNG-01", "MERCH-X", 30_000_00L, PoisonFaultAtStep: 4));
        Assert.Equal(WorkflowStatus.Compensated, compensated.FinalStatus);
        Assert.Equal(2, compensated.StepsReplayedFromLog);
        Assert.Equal(2, compensated.CompensationsExecuted);
        Assert.Equal(250_000_00L, compensated.FinalBalanceCents);
        Assert.Equal(0L, compensated.FinalReservedCents);

        var compSteps = compensated.Events
            .Where(e => e.EventType == "CompensationCompleted")
            .Select(e => e.StepName)
            .ToArray();
        Assert.Equal(["RefundLedger", "ReleaseFunds"], compSteps);
    }

    [Fact]
    public void PoisonFaultAtStep2_OnlyCompensatesReserveFunds()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);

        var res = engine.ExecuteOrReplay(new SettlementRequest("WF-POISON-2", "ACC-CONCUNG-01", "MERCH-2", 25_000_00L, PoisonFaultAtStep: 2));
        Assert.Equal(WorkflowStatus.Compensated, res.FinalStatus);
        Assert.Equal(1, res.CompensationsExecuted);
        Assert.Equal(250_000_00L, res.FinalBalanceCents);
        Assert.Equal(0L, res.FinalReservedCents);
    }

    [Fact]
    public void ImmutableEventLog_DetectsPayloadTamperingInSha256HashChain()
    {
        var log = new ImmutableEventLog();
        log.Append("WF-H1", "WorkflowStarted", "Orchestrator", "RUNNING", "k1", "{\"a\":1}");
        log.Append("WF-H1", "ActivityCompleted", "ReserveFunds", "COMMITTED", "k2", "{\"a\":2}");
        log.Append("WF-H1", "WorkflowCompleted", "Orchestrator", "COMPLETED", "k3", "{\"a\":3}");

        var validList = log.GetAllEvents().ToList();
        Assert.True(ImmutableEventLog.VerifyHashChain(validList));

        // Tamper middle event payload
        validList[1] = validList[1] with { PayloadJson = "{\"a\":999999}" };
        Assert.False(ImmutableEventLog.VerifyHashChain(validList));
    }

    [Fact]
    public void ImmutableEventLog_DetectsBrokenPrevHashLink()
    {
        var log = new ImmutableEventLog();
        log.Append("WF-H2", "WorkflowStarted", "Orchestrator", "RUNNING", "k1", "{}");
        log.Append("WF-H2", "WorkflowCompleted", "Orchestrator", "COMPLETED", "k2", "{}");

        var events = log.GetAllEvents().ToList();
        events[1] = events[1] with { PrevHash = "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" };
        Assert.False(ImmutableEventLog.VerifyHashChain(events));
    }

    [Fact]
    public void OutboxDispatcher_TransitionsPendingToDispatched_AndDeadLettersAfterThreeFailures()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);
        engine.ExecuteOrReplay(new SettlementRequest("WF-OUT-1", "ACC-CONCUNG-01", "M1", 10_000_00L));

        // Fail 3 times -> DeadLettered
        Assert.Equal(0, log.DispatchPendingOutbox(_ => false));
        Assert.Equal(OutboxState.Pending, log.GetOutboxMessages("WF-OUT-1")[0].State);
        Assert.Equal(0, log.DispatchPendingOutbox(_ => false));
        Assert.Equal(0, log.DispatchPendingOutbox(_ => false));
        Assert.Equal(OutboxState.DeadLettered, log.GetOutboxMessages("WF-OUT-1")[0].State);
        Assert.Equal(3, log.GetOutboxMessages("WF-OUT-1")[0].Attempts);

        // Fresh workflow dispatches cleanly on attempt 1
        engine.ExecuteOrReplay(new SettlementRequest("WF-OUT-2", "ACC-CONCUNG-01", "M2", 5_000_00L));
        Assert.Equal(1, log.DispatchPendingOutbox(_ => true));
        Assert.Equal(OutboxState.Dispatched, log.GetOutboxMessages("WF-OUT-2")[0].State);
    }

    [Fact]
    public async Task HybridCacheStampedeShield_Coalesces200ConcurrentMissesIntoSingleOriginCall()
    {
        var shield = new HybridCacheStampedeShield();
        var factoryCalls = 0;

        var tasks = Enumerable.Range(0, 200).Select(_ => shield.GetOrCreateAsync(
            "hot-key-concung-700",
            async ct =>
            {
                Interlocked.Increment(ref factoryCalls);
                await Task.Delay(15, ct);
                return new CachedAccountSnapshot("ACC-CONCUNG-01", 250_000_00L, 7, DateTimeOffset.UtcNow.UtcTicks);
            },
            TimeSpan.FromSeconds(30)));

        var results = await Task.WhenAll(tasks);
        Assert.Equal(1, factoryCalls);
        Assert.Equal(1, shield.OriginDbCalls);
        Assert.All(results, r => Assert.Equal(250_000_00L, r.BalanceCents));
    }

    [Fact]
    public async Task HybridCacheBenchmark_DemonstratesStampedeReduction()
    {
        var shield = new HybridCacheStampedeShield();
        var bench = await shield.RunStampedeBenchmarkAsync(concurrentRequests: 64, simulatedDbMs: 6);

        Assert.Equal(64, bench.ConcurrentRequests);
        Assert.Equal(64, bench.NaiveDbHits);
        Assert.Equal(1, bench.HybridCacheDbHits);
        Assert.Equal(63, bench.CoalescedRequests);
        Assert.True(bench.EstimatedBytesSaved > 0);
    }

    [Fact]
    public void AotSourceGeneratedJsonContext_RoundTripsSettlementAndResult()
    {
        var req = new SettlementRequest("WF-AOT-1", "ACC-CONCUNG-01", "M-AOT", 99_500L, CrashAtStep: 3);
        var json = JsonSerializer.Serialize(req, ChronicleJsonContext.Default.SettlementRequest);
        var decoded = JsonSerializer.Deserialize(json, ChronicleJsonContext.Default.SettlementRequest);

        Assert.NotNull(decoded);
        Assert.Equal(req.WorkflowId, decoded.WorkflowId);
        Assert.Equal(req.AmountCents, decoded.AmountCents);
        Assert.Equal(3, decoded.CrashAtStep);

        var snap = new CachedAccountSnapshot("ACC-1", 123456, 3, 999);
        Assert.True(HybridCacheStampedeShield.SerializeZeroCopySize(snap) > 30);
    }

    [Fact]
    public void RejectsInvalidAmountOrInsufficientBalance()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            engine.ExecuteOrReplay(new SettlementRequest("WF-BAD", "ACC-CONCUNG-01", "M", 0)));

        Assert.Throws<InvalidOperationException>(() =>
            engine.ExecuteOrReplay(new SettlementRequest("WF-OVER", "ACC-CONCUNG-01", "M", 999_999_999_00L)));
    }

    [Fact]
    public void IdempotentEventAppend_ReturnsSameEventForDuplicateKey()
    {
        var log = new ImmutableEventLog();
        var e1 = log.Append("WF-DUP", "ActivityCompleted", "ReserveFunds", "COMMITTED", "dup-key", "{\"v\":1}");
        var e2 = log.Append("WF-DUP", "ActivityCompleted", "ReserveFunds", "COMMITTED", "dup-key", "{\"v\":2}");

        Assert.Equal(e1.SequenceId, e2.SequenceId);
        Assert.Equal(e1.Sha256Hash, e2.Sha256Hash);
        Assert.Single(log.GetAllEvents());
    }

    [Fact]
    public void CrossRuntimeSha256HashChain_MatchesTypeScriptGoldenVectorsBitForBit()
    {
        const string expectedH1 = "53d81c62b6c6c7ae46beb3bea79e14ff06b0bfa14b3e8725cda0fff42461df45";
        const string expectedH2 = "fc51c98a6e0e255730be1884e9eb6284eb8eb0c79c39f923866773bbe627aaca";
        const string expectedH3 = "f3ce4d73189c3e979e5033ee1ffb2a9db7e6c0a8d6d6ddbe0bbdfbcbfca56589";

        var h1 = ImmutableEventLog.ComputeCanonicalEventHash(
            1,
            "WF-PARITY-01",
            "WorkflowStarted",
            "Orchestrator",
            "RUNNING",
            "WF-PARITY-01:start:0",
            "{\"accountId\":\"ACC-CONCUNG-01\",\"amountCents\":450000}",
            ImmutableEventLog.GenesisHash,
            "2026-12-04T00:00:00.000Z");

        var h2 = ImmutableEventLog.ComputeCanonicalEventHash(
            2,
            "WF-PARITY-01",
            "ActivityCompleted",
            "ReserveFunds",
            "COMMITTED",
            "WF-PARITY-01:step:ReserveFunds",
            "{\"step\":1,\"accountId\":\"ACC-CONCUNG-01\",\"amountCents\":450000}",
            h1,
            "2026-12-04T00:00:01.000Z");

        var h3 = ImmutableEventLog.ComputeCanonicalEventHash(
            3,
            "LEDGER-SHARD-01",
            "ZombieCommitRejected",
            "StorageFencingGuard",
            "STALE_FENCING_TOKEN",
            "LEDGER-SHARD-01:zombie:worker-ap-southeast-1a:1:1",
            "{\"submittedToken\":1,\"currentEpoch\":2}",
            h2,
            "2026-12-04T00:00:02.000Z");

        Assert.Equal(expectedH1, h1);
        Assert.Equal(expectedH2, h2);
        Assert.Equal(expectedH3, h3);
    }

    [Fact]
    public void AotSourceGenJsonContext_RoundTripsTimerAndFencingContracts()
    {
        var timerReq = new TimerScheduleReplayRequest(
            WorkflowId: "WF-TIMER-AOT",
            TimerId: "TMR-01",
            CronExpression: "*/5 * * * *",
            MisfirePolicy: MisfirePolicy.CATCH_UP,
            ScheduledAtUnixSeconds: 1764806400,
            SleepDurationSeconds: 300,
            OutageDurationSeconds: 900);

        var timerJson = JsonSerializer.Serialize(timerReq, ChronicleJsonContext.Default.TimerScheduleReplayRequest);
        Assert.Contains("\"CATCH_UP\"", timerJson, StringComparison.Ordinal);
        var timerDecoded = JsonSerializer.Deserialize(timerJson, ChronicleJsonContext.Default.TimerScheduleReplayRequest);
        Assert.NotNull(timerDecoded);
        Assert.Equal(MisfirePolicy.CATCH_UP, timerDecoded.MisfirePolicy);
        Assert.Equal("*/5 * * * *", timerDecoded.CronExpression);

        var fenceReq = new FencingGuardRequest(
            PartitionKey: "LEDGER-SHARD-01",
            WorkerId: "worker-us-east-1b",
            Region: "us-east-1",
            Action: FencingAction.SIMULATE_SPLIT_BRAIN,
            FencingToken: 2,
            AmountCents: 450_000);

        var fenceJson = JsonSerializer.Serialize(fenceReq, ChronicleJsonContext.Default.FencingGuardRequest);
        Assert.Contains("\"SIMULATE_SPLIT_BRAIN\"", fenceJson, StringComparison.Ordinal);
        var fenceDecoded = JsonSerializer.Deserialize(fenceJson, ChronicleJsonContext.Default.FencingGuardRequest);
        Assert.NotNull(fenceDecoded);
        Assert.Equal(FencingAction.SIMULATE_SPLIT_BRAIN, fenceDecoded.Action);
        Assert.Equal(2L, fenceDecoded.FencingToken);
    }

    [Fact]
    public void MultipleIndependentWorkflows_ShareSingleHashChainWithoutCrossContamination()
    {
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);

        var r1 = engine.ExecuteOrReplay(new SettlementRequest("WF-ISO-A", "ACC-CONCUNG-01", "M1", 10_000_00L));
        var r2 = engine.ExecuteOrReplay(new SettlementRequest("WF-ISO-B", "ACC-US-CLIENT-02", "M2", 20_000_00L));

        Assert.Equal(WorkflowStatus.Completed, r1.FinalStatus);
        Assert.Equal(WorkflowStatus.Completed, r2.FinalStatus);
        Assert.True(log.VerifyHashChain());
        Assert.Equal(240_000_00L, engine.GetAccount("ACC-CONCUNG-01").BalanceCents);
        Assert.Equal(100_000_00L, engine.GetAccount("ACC-US-CLIENT-02").BalanceCents);
        Assert.Equal(r1.Events.Count + r2.Events.Count, log.GetAllEvents().Count);
    }
}
