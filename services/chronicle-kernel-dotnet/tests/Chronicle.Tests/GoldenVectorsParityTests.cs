using System.Text.Json;
using Chronicle.Core;
using Xunit;

namespace Chronicle.Tests;

public sealed class GoldenVectorsParityTests
{
    private static readonly JsonDocument VectorsDoc = LoadGoldenVectors();

    private static JsonDocument LoadGoldenVectors()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            var candidate = Path.Combine(dir.FullName, "tests", "golden_vectors.json");
            if (File.Exists(candidate))
            {
                return JsonDocument.Parse(File.ReadAllText(candidate));
            }
            dir = dir.Parent;
        }
        throw new FileNotFoundException("Could not locate shared tests/golden_vectors.json from test output directory.");
    }

    [Fact]
    public void SharedGoldenVectorsFile_HasExpectedSchemaAndGenesisHash()
    {
        var root = VectorsDoc.RootElement;
        Assert.Equal("chronicle-golden-vectors-v11.0", root.GetProperty("schemaVersion").GetString());
        Assert.Equal(ImmutableEventLog.GenesisHash, root.GetProperty("genesisHash").GetString());
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    public void CanonicalSha256EventHash_MatchesGoldenVectorsBitForBit(int index)
    {
        var v = VectorsDoc.RootElement.GetProperty("hashChainVectors")[index];
        var hash = ImmutableEventLog.ComputeCanonicalEventHash(
            seq: v.GetProperty("seqId").GetInt64(),
            workflowId: v.GetProperty("workflowId").GetString()!,
            eventType: v.GetProperty("eventType").GetString()!,
            stepName: v.GetProperty("stepName").GetString()!,
            status: v.GetProperty("status").GetString()!,
            idempotencyKey: v.GetProperty("idempotencyKey").GetString()!,
            payloadJson: v.GetProperty("payloadJson").GetString()!,
            prevHash: v.GetProperty("prevHash").GetString()!,
            timestampToken: v.GetProperty("timestampIso").GetString()!);

        Assert.Equal(v.GetProperty("expectedSha256").GetString(), hash);
    }

    [Fact]
    public void EventHashChain_DetectsSingleBytePayloadTampering()
    {
        var v0 = VectorsDoc.RootElement.GetProperty("hashChainVectors")[0];
        var originalHash = v0.GetProperty("expectedSha256").GetString()!;
        var tamperedHash = ImmutableEventLog.ComputeCanonicalEventHash(
            seq: v0.GetProperty("seqId").GetInt64(),
            workflowId: v0.GetProperty("workflowId").GetString()!,
            eventType: v0.GetProperty("eventType").GetString()!,
            stepName: v0.GetProperty("stepName").GetString()!,
            status: v0.GetProperty("status").GetString()!,
            idempotencyKey: v0.GetProperty("idempotencyKey").GetString()!,
            payloadJson: "{\"accountId\":\"ACC-CONCUNG-01\",\"amountCents\":999999999}",
            prevHash: v0.GetProperty("prevHash").GetString()!,
            timestampToken: v0.GetProperty("timestampIso").GetString()!);

        Assert.NotEqual(originalHash, tamperedHash);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    public void ReplayStateHash_MatchesGoldenVectorsDeterministically(int index)
    {
        var v = VectorsDoc.RootElement.GetProperty("replayStateHashVectors")[index];
        var completed = v.GetProperty("completedSteps").EnumerateArray().Select(e => e.GetString()!).ToList();
        var compensated = v.GetProperty("compensatedSteps").EnumerateArray().Select(e => e.GetString()!).ToList();

        var projection = DurableParityEngine.ComputeReplayStateProjection(
            workflowId: v.GetProperty("workflowId").GetString()!,
            finalStatus: v.GetProperty("finalStatus").GetString()!,
            completedSteps: completed,
            compensatedSteps: compensated,
            balanceCents: v.GetProperty("balanceCents").GetInt64(),
            reservedCents: v.GetProperty("reservedCents").GetInt64(),
            sideEffectCount: v.GetProperty("sideEffectCount").GetInt32(),
            headEventHash: v.GetProperty("headEventHash").GetString()!);

        Assert.Equal(v.GetProperty("expectedReplayStateHash").GetString(), projection.ReplayStateHash);
    }

    [Fact]
    public void SagaExecution_CrashAtStep3ThenReplay_MatchesGoldenVectorWithZeroDoubleDebits()
    {
        var v = VectorsDoc.RootElement.GetProperty("sagaExecutionVectors")[0];
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);

        var wfId = v.GetProperty("workflowId").GetString()!;
        var accId = v.GetProperty("accountId").GetString()!;
        var merchantId = v.GetProperty("merchantId").GetString()!;
        var amount = v.GetProperty("amountCents").GetInt64();
        var crashStep = v.GetProperty("crashAtStep").GetInt32();

        var crashed = engine.ExecuteOrReplay(new SettlementRequest(wfId, accId, merchantId, amount, CrashAtStep: crashStep));
        Assert.Equal(WorkflowStatus.Crashed, crashed.FinalStatus);
        Assert.Equal(v.GetProperty("expectedCrashLiveSteps").GetInt32(), crashed.StepsExecutedLive);

        var recovered = engine.ExecuteOrReplay(new SettlementRequest(wfId, accId, merchantId, amount));
        Assert.Equal(WorkflowStatus.Completed, recovered.FinalStatus);
        Assert.Equal(v.GetProperty("expectedReplayReplayedSteps").GetInt32(), recovered.StepsReplayedFromLog);
        Assert.Equal(v.GetProperty("expectedReplayLiveSteps").GetInt32(), recovered.StepsExecutedLive);
        Assert.Equal(v.GetProperty("expectedFinalSideEffects").GetInt32(), recovered.SideEffectCount);
        Assert.Equal(v.GetProperty("expectedFinalBalanceCents").GetInt64(), recovered.FinalBalanceCents);
        Assert.Equal(v.GetProperty("expectedFinalReservedCents").GetInt64(), recovered.FinalReservedCents);
        Assert.True(recovered.HashChainValid);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    public void SagaExecution_PoisonFaultLifoCompensation_MatchesGoldenVectors(int vectorIdx)
    {
        var v = VectorsDoc.RootElement.GetProperty("sagaExecutionVectors")[vectorIdx];
        var log = new ImmutableEventLog();
        var engine = new DurableSagaEngine(log);

        var result = engine.ExecuteOrReplay(new SettlementRequest(
            WorkflowId: v.GetProperty("workflowId").GetString()!,
            AccountId: v.GetProperty("accountId").GetString()!,
            MerchantId: v.GetProperty("merchantId").GetString()!,
            AmountCents: v.GetProperty("amountCents").GetInt64(),
            PoisonFaultAtStep: v.GetProperty("poisonFaultAtStep").GetInt32()));

        var expectedComps = v.GetProperty("expectedCompensations").EnumerateArray().Select(e => e.GetString()!).ToList();
        var actualComps = result.Events
            .Where(e => e.EventType == "CompensationCompleted")
            .Select(e => e.StepName)
            .ToList();

        Assert.Equal(WorkflowStatus.Compensated, result.FinalStatus);
        Assert.Equal(expectedComps, actualComps);
        Assert.Equal(v.GetProperty("expectedFinalBalanceCents").GetInt64(), result.FinalBalanceCents);
        Assert.Equal(v.GetProperty("expectedFinalReservedCents").GetInt64(), result.FinalReservedCents);
        Assert.Contains(result.OutboxMessages, m => m.Topic == v.GetProperty("expectedOutboxTopic").GetString());
        Assert.True(result.HashChainValid);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    public void DecorrelatedJitterSchedule_MatchesGoldenVectorsBitForBit(int vectorIdx)
    {
        var v = VectorsDoc.RootElement.GetProperty("decorrelatedJitterVectors")[vectorIdx];
        var res = DurableParityEngine.ComputeDecorrelatedJitterSchedule(
            baseMs: v.GetProperty("baseMs").GetInt32(),
            capMs: v.GetProperty("capMs").GetInt32(),
            maxAttempts: v.GetProperty("maxAttempts").GetInt32(),
            seed: v.GetProperty("seed").GetUInt32());

        Assert.Equal(v.GetProperty("totalCumulativeMs").GetInt32(), res.TotalCumulativeMs);
        var expectedSteps = v.GetProperty("steps");
        Assert.Equal(expectedSteps.GetArrayLength(), res.Steps.Count);

        for (var i = 0; i < res.Steps.Count; i++)
        {
            var es = expectedSteps[i];
            var act = res.Steps[i];
            Assert.Equal(es.GetProperty("attempt").GetInt32(), act.Attempt);
            Assert.Equal(es.GetProperty("upperBoundMs").GetInt32(), act.UpperBoundMs);
            Assert.Equal(es.GetProperty("delayMs").GetInt32(), act.DelayMs);
            Assert.Equal(es.GetProperty("cumulativeMs").GetInt32(), act.CumulativeMs);
            Assert.InRange(act.DelayMs, res.BaseMs, res.CapMs);
        }
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    [InlineData(4)]
    [InlineData(5)]
    public void NonDeterminismVersionPatchDetection_MatchesGoldenVectors(int vectorIdx)
    {
        var v = VectorsDoc.RootElement.GetProperty("nonDeterminismPatchVectors")[vectorIdx];
        var recordedSteps = v.GetProperty("recordedSteps").EnumerateArray().Select(e => e.GetString()!).ToList();
        var candidateSteps = v.GetProperty("candidateSteps").EnumerateArray().Select(e => e.GetString()!).ToList();
        var recordedPatches = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (var prop in v.GetProperty("recordedPatches").EnumerateObject())
        {
            recordedPatches[prop.Name] = prop.Value.GetInt32();
        }
        var decls = v.GetProperty("patchDeclarations").EnumerateArray()
            .Select(d => new PatchVersionDeclaration(
                d.GetProperty("changeId").GetString()!,
                d.GetProperty("minSupported").GetInt32(),
                d.GetProperty("maxSupported").GetInt32()))
            .ToList();

        var result = DurableParityEngine.EvaluateWorkflowDeterminism(
            new DeterminismCheckRequest(recordedSteps, candidateSteps, recordedPatches, decls));

        Assert.Equal(v.GetProperty("expectedCompatible").GetBoolean(), result.Compatible);
        Assert.Equal(v.GetProperty("expectedCode").GetString(), result.Code);
        Assert.Equal(v.GetProperty("expectedMismatchIndex").GetInt32(), result.MismatchIndex);

        if (v.TryGetProperty("expectedStep", out var expStep) && expStep.ValueKind == JsonValueKind.String)
        {
            Assert.Equal(expStep.GetString(), result.ExpectedStep);
        }
        if (v.TryGetProperty("actualStep", out var actStep) && actStep.ValueKind == JsonValueKind.String)
        {
            Assert.Equal(actStep.GetString(), result.ActualStep);
        }
        if (v.TryGetProperty("expectedResolvedVersion", out var expVer) && expVer.ValueKind == JsonValueKind.Number)
        {
            Assert.Equal(expVer.GetInt32(), result.ResolvedVersion);
        }
        if (v.TryGetProperty("expectedViolatingChangeId", out var expCid) && expCid.ValueKind == JsonValueKind.String)
        {
            Assert.Equal(expCid.GetString(), result.ViolatingChangeId);
        }
    }

    [Fact]
    public void IdempotencyKeyDeduplicationFence_MatchesGoldenVectorsExactly()
    {
        var section = VectorsDoc.RootElement.GetProperty("idempotencyFenceVectors");
        var ops = section.GetProperty("operations").EnumerateArray()
            .Select(o => new IdempotencyFenceOperation(
                TenantId: o.GetProperty("tenantId").GetString()!,
                IdempotencyKey: o.GetProperty("idempotencyKey").GetString()!,
                PayloadJson: o.GetProperty("payloadJson").GetString()!,
                NowUnixSeconds: o.GetProperty("nowUnixSeconds").GetInt64(),
                TtlSeconds: o.GetProperty("ttlSeconds").GetInt64()))
            .ToList();

        var decisions = DurableParityEngine.EvaluateIdempotencyFenceSequence(ops);
        var expected = section.GetProperty("expectedDecisions");
        Assert.Equal(expected.GetArrayLength(), decisions.Count);

        for (var i = 0; i < decisions.Count; i++)
        {
            var e = expected[i];
            var d = decisions[i];
            Assert.Equal(e.GetProperty("httpStatus").GetInt32(), d.HttpStatus);
            Assert.Equal(e.GetProperty("outcome").GetString(), d.Outcome);
            Assert.Equal(e.GetProperty("sideEffectExecuted").GetBoolean(), d.SideEffectExecuted);
            Assert.Equal(e.GetProperty("cumulativeSideEffects").GetInt32(), d.CumulativeSideEffects);
            Assert.Equal(e.GetProperty("payloadSha256").GetString(), d.PayloadSha256);
        }
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    public void TimerWheelHashedBucketPosition_MatchesGoldenVectors(int idx)
    {
        var v = VectorsDoc.RootElement.GetProperty("timerWheelVectors").GetProperty("wheelPositionChecks")[idx];
        var (slot, round) = DurableTimerEngine.ComputeWheelPosition(
            fireAtUnixSeconds: v.GetProperty("fireAt").GetInt64(),
            baseUnixSeconds: v.GetProperty("base").GetInt64(),
            wheelSlots: v.GetProperty("slots").GetInt32(),
            tickSeconds: v.GetProperty("tickSec").GetInt32());

        Assert.Equal(v.GetProperty("expectedSlot").GetInt32(), slot);
        Assert.Equal(v.GetProperty("expectedRound").GetInt32(), round);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(2)]
    public void TimerWheelCronMisfirePolicies_MatchGoldenVectorsWithZeroDuplicateReplay(int idx)
    {
        var v = VectorsDoc.RootElement.GetProperty("timerWheelVectors").GetProperty("misfirePolicies")[idx];
        var log = new ImmutableEventLog();
        var timer = new DurableTimerEngine(log);
        var policy = Enum.Parse<MisfirePolicy>(v.GetProperty("policy").GetString()!);
        var baseUnix = v.GetProperty("baseUnix").GetInt64();
        var outageSec = v.GetProperty("outageSec").GetInt64();

        var req = new TimerScheduleReplayRequest(
            WorkflowId: $"GV-TIMER-{policy}",
            TimerId: $"CRON-{policy}",
            CronExpression: v.GetProperty("cron").GetString()!,
            MisfirePolicy: policy,
            ScheduledAtUnixSeconds: baseUnix,
            SleepDurationSeconds: 300,
            OutageDurationSeconds: outageSec,
            CurrentTimeUnixSeconds: baseUnix + outageSec,
            SimulateSigkillDuringSleep: true);

        var first = timer.ScheduleAndReplay(req);
        Assert.Equal(v.GetProperty("expectedDue").GetInt32(), first.DueOccurrencesCount);
        Assert.Equal(v.GetProperty("expectedFired").GetInt32(), first.FiredCount);
        Assert.Equal(v.GetProperty("expectedSkipped").GetInt32(), first.SkippedCount);

        var replay = timer.ScheduleAndReplay(req);
        Assert.Equal(0, replay.FiredCount);
        Assert.Equal(first.FiredCount, replay.DuplicateFiresPrevented);
        Assert.True(replay.HashChainValid);
    }

    [Fact]
    public void MonotonicEpochFencingSplitBrainGuard_MatchesGoldenVector()
    {
        var v = VectorsDoc.RootElement.GetProperty("fencingSplitBrainVectors");
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        var res = engine.Execute(new FencingGuardRequest(
            PartitionKey: v.GetProperty("partitionKey").GetString()!,
            WorkerId: v.GetProperty("failoverWorkerId").GetString()!,
            Region: v.GetProperty("failoverRegion").GetString()!,
            Action: FencingAction.SIMULATE_SPLIT_BRAIN,
            AmountCents: v.GetProperty("amountCents").GetInt64(),
            LeaseTtlMs: v.GetProperty("leaseTtlMs").GetInt64(),
            NowUnixMs: v.GetProperty("nowUnixMs").GetInt64(),
            ZombieWorkerId: v.GetProperty("zombieWorkerId").GetString()!,
            ZombieRegion: v.GetProperty("zombieRegion").GetString()!));

        Assert.False(res.Accepted);
        Assert.Equal(v.GetProperty("expectedHttpStatus").GetInt32(), res.HttpStatus);
        Assert.Equal(v.GetProperty("expectedErrorCode").GetString(), res.ErrorCode);
        Assert.Equal(v.GetProperty("expectedSubmittedToken").GetInt64(), res.SubmittedToken);
        Assert.Equal(v.GetProperty("expectedCurrentEpoch").GetInt64(), res.CurrentEpoch);
        Assert.Equal(v.GetProperty("expectedZombieCommitsRejected").GetInt32(), res.ZombieCommitsRejected);
        Assert.Equal(v.GetProperty("expectedCommittedDeltaCents").GetInt64(), res.CommittedDeltaCents);
        Assert.Equal(v.GetProperty("expectedQuorumSatisfied").GetBoolean(), res.QuorumSatisfied);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    public void HybridCacheStampedeCoalescing_MatchesGoldenVectors(int idx)
    {
        var v = VectorsDoc.RootElement.GetProperty("hybridCacheStampedeVectors")[idx];
        var m = DurableParityEngine.ComputeHybridCacheStampedeMetrics(
            v.GetProperty("concurrentRequests").GetInt32(),
            v.GetProperty("originLatencyMs").GetInt32());

        Assert.Equal(v.GetProperty("expectedNaiveDbHits").GetInt32(), m.NaiveDbHits);
        Assert.Equal(v.GetProperty("expectedHybridDbHits").GetInt32(), m.HybridDbHits);
        Assert.Equal(v.GetProperty("expectedCoalesced").GetInt32(), m.CoalescedRequests);
        Assert.Equal(v.GetProperty("expectedNaiveP99Ms").GetDouble(), m.NaiveP99Ms);
        Assert.Equal(v.GetProperty("expectedHybridP99Ms").GetDouble(), m.HybridP99Ms);
        Assert.Equal(v.GetProperty("expectedNaiveAllocKb").GetInt32(), m.NaiveAllocKb);
        Assert.Equal(v.GetProperty("expectedHybridAllocKb").GetInt32(), m.HybridAllocKb);
    }
}
