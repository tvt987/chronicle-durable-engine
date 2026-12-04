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
}
