using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Chronicle.Core;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Chronicle.Tests;

public sealed class ChronicleApiIntegrationTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;

    public ChronicleApiIntegrationTests(WebApplicationFactory<Program> factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GetHealth_ReturnsV3AotStatusAndIntactHashChain()
    {
        using var client = _factory.CreateClient();
        var response = await client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var payload = await response.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.HealthStatusResponse);
        Assert.NotNull(payload);
        Assert.Equal("chronicle-durable-kernel", payload.Service);
        Assert.Equal("3.0.0", payload.Version);
        Assert.True(payload.AotSourceGenEnabled);
        Assert.True(payload.EventChainIntact);
    }

    [Fact]
    public async Task PostWorkflowExecute_HappyPath_ReturnsCompletedWithAtomicOutbox()
    {
        using var client = _factory.CreateClient();
        var wfId = $"WF-API-HAPPY-{Guid.NewGuid():N}";
        var req = new SettlementRequest(wfId, "ACC-CONCUNG-01", "MERCH-700", 12_500L);

        var response = await client.PostAsJsonAsync("/api/v1/workflows/execute", req, ChronicleJsonContext.Default.SettlementRequest);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var result = await response.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.SagaExecutionResult);
        Assert.NotNull(result);
        Assert.Equal(WorkflowStatus.Completed, result.FinalStatus);
        Assert.Equal(6, result.StepsExecutedLive);
        Assert.True(result.HashChainValid);
        Assert.Single(result.OutboxMessages);
    }

    [Fact]
    public async Task PostWorkflowExecute_CrashThenReplay_CompletesWithZeroDoubleDebit()
    {
        using var client = _factory.CreateClient();
        var wfId = $"WF-API-REPLAY-{Guid.NewGuid():N}";

        var crashRes = await client.PostAsJsonAsync(
            "/api/v1/workflows/execute",
            new SettlementRequest(wfId, "ACC-US-CLIENT-02", "MERCH-US", 20_000L, CrashAtStep: 3),
            ChronicleJsonContext.Default.SettlementRequest);
        Assert.Equal(HttpStatusCode.OK, crashRes.StatusCode);
        var crashed = await crashRes.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.SagaExecutionResult);
        Assert.NotNull(crashed);
        Assert.Equal(WorkflowStatus.Crashed, crashed.FinalStatus);

        var replayRes = await client.PostAsJsonAsync(
            "/api/v1/workflows/execute",
            new SettlementRequest(wfId, "ACC-US-CLIENT-02", "MERCH-US", 20_000L),
            ChronicleJsonContext.Default.SettlementRequest);
        Assert.Equal(HttpStatusCode.OK, replayRes.StatusCode);
        var recovered = await replayRes.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.SagaExecutionResult);
        Assert.NotNull(recovered);
        Assert.Equal(WorkflowStatus.Completed, recovered.FinalStatus);
        Assert.Equal(2, recovered.StepsReplayedFromLog);
        Assert.Equal(6, recovered.SideEffectCount);
    }

    [Fact]
    public async Task PostWorkflowExecute_InvalidAmount_Returns400ProblemDetails()
    {
        using var client = _factory.CreateClient();
        var response = await client.PostAsJsonAsync(
            "/api/v1/workflows/execute",
            new SettlementRequest("", "ACC-CONCUNG-01", "M1", 0),
            ChronicleJsonContext.Default.SettlementRequest);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task GetWorkflowEvents_AndOutboxDispatch_WorkEndToEnd()
    {
        using var client = _factory.CreateClient();
        var wfId = $"WF-API-EVT-{Guid.NewGuid():N}";
        await client.PostAsJsonAsync(
            "/api/v1/workflows/execute",
            new SettlementRequest(wfId, "ACC-CONCUNG-01", "M1", 5_000L),
            ChronicleJsonContext.Default.SettlementRequest);

        var eventsRes = await client.GetAsync($"/api/v1/workflows/{wfId}/events");
        Assert.Equal(HttpStatusCode.OK, eventsRes.StatusCode);
        var events = await eventsRes.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.IReadOnlyListWorkflowEvent);
        Assert.NotNull(events);
        Assert.True(events.Count >= 8);

        var outboxRes = await client.GetAsync("/api/v1/outbox");
        Assert.Equal(HttpStatusCode.OK, outboxRes.StatusCode);

        var dispatchRes = await client.PostAsync("/api/v1/outbox/dispatch", content: null);
        Assert.Equal(HttpStatusCode.OK, dispatchRes.StatusCode);
        var dispatched = await dispatchRes.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.OutboxDispatchResponse);
        Assert.NotNull(dispatched);
        Assert.True(dispatched.Dispatched >= 0);
    }

    [Fact]
    public async Task PostHybridCacheBenchmark_CoalescesConcurrentStampedeIntoOneOriginCall()
    {
        using var client = _factory.CreateClient();
        var response = await client.PostAsync("/api/v1/hybrid-cache/benchmark?concurrency=32", content: null);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var bench = await response.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.StampedeBenchmarkResult);
        Assert.NotNull(bench);
        Assert.Equal(32, bench.ConcurrentRequests);
        Assert.Equal(32, bench.NaiveDbHits);
        Assert.Equal(1, bench.HybridCacheDbHits);
        Assert.Equal(31, bench.CoalescedRequests);
    }

    [Fact]
    public async Task PostTimersScheduleReplay_FireOncePolicy_CoalescesOutageTicksAndPreservesCheckpoint()
    {
        using var client = _factory.CreateClient();
        var wfId = $"WF-API-TMR-ONCE-{Guid.NewGuid():N}";
        var req = new TimerScheduleReplayRequest(
            WorkflowId: wfId,
            TimerId: "CRON-SETTLE",
            CronExpression: "*/5 * * * *",
            MisfirePolicy: MisfirePolicy.FIRE_ONCE,
            ScheduledAtUnixSeconds: 1764806400L,
            SleepDurationSeconds: 300,
            OutageDurationSeconds: 1200,
            CurrentTimeUnixSeconds: 1764806400L + 1500,
            SimulateSigkillDuringSleep: true);

        var res = await client.PostAsJsonAsync("/api/v1/timers/schedule-replay", req, ChronicleJsonContext.Default.TimerScheduleReplayRequest);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.TimerScheduleReplayResult);
        Assert.NotNull(body);
        Assert.Equal(MisfirePolicy.FIRE_ONCE, body.MisfirePolicy);
        Assert.Equal(5, body.DueOccurrencesCount);
        Assert.Equal(1, body.FiredCount);
        Assert.Equal(4, body.SkippedCount);
        Assert.True(body.CheckpointPreservedAcrossSigkill);
        Assert.True(body.HashChainValid);

        var ckptRes = await client.GetAsync($"/api/v1/timers/{wfId}");
        Assert.Equal(HttpStatusCode.OK, ckptRes.StatusCode);
        var ckpts = await ckptRes.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.IReadOnlyListTimerCheckpointState);
        Assert.NotNull(ckpts);
        Assert.Single(ckpts);
    }

    [Fact]
    public async Task PostTimersScheduleReplay_CatchUpReplayTwice_PreventsDuplicateFires()
    {
        using var client = _factory.CreateClient();
        var req = new TimerScheduleReplayRequest(
            WorkflowId: $"WF-API-TMR-CU-{Guid.NewGuid():N}",
            TimerId: "CRON-BILLING",
            CronExpression: "*/5 * * * *",
            MisfirePolicy: MisfirePolicy.CATCH_UP,
            ScheduledAtUnixSeconds: 1764806400L,
            SleepDurationSeconds: 300,
            OutageDurationSeconds: 900,
            CurrentTimeUnixSeconds: 1764806400L + 1200);

        var firstRes = await client.PostAsJsonAsync("/api/v1/timers/schedule-replay", req, ChronicleJsonContext.Default.TimerScheduleReplayRequest);
        var first = await firstRes.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.TimerScheduleReplayResult);
        Assert.NotNull(first);
        Assert.Equal(4, first.FiredCount);

        var secondRes = await client.PostAsJsonAsync("/api/v1/timers/schedule-replay", req, ChronicleJsonContext.Default.TimerScheduleReplayRequest);
        var second = await secondRes.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.TimerScheduleReplayResult);
        Assert.NotNull(second);
        Assert.Equal(0, second.FiredCount);
        Assert.Equal(4, second.DuplicateFiresPrevented);
    }

    [Fact]
    public async Task PostTimersScheduleReplay_InvalidCronExpression_Returns400()
    {
        using var client = _factory.CreateClient();
        var req = new TimerScheduleReplayRequest(
            WorkflowId: "WF-BAD-CRON",
            TimerId: "T-BAD",
            CronExpression: "99 99 * * *");

        var res = await client.PostAsJsonAsync("/api/v1/timers/schedule-replay", req, ChronicleJsonContext.Default.TimerScheduleReplayRequest);
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task PostClusterFencingGuard_RejectsStaleZombieWorkerWith409StaleFencingToken()
    {
        using var client = _factory.CreateClient();
        var partKey = $"SHARD-API-{Guid.NewGuid():N}";
        const long t0 = 1_764_806_400_000L;

        // 1. APAC Worker acquires Epoch #1
        var r1 = await client.PostAsJsonAsync(
            "/api/v1/cluster/fencing-guard",
            new FencingGuardRequest(partKey, "worker-ap-1", "ap-southeast-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 5_000, NowUnixMs: t0),
            ChronicleJsonContext.Default.FencingGuardRequest);
        Assert.Equal(HttpStatusCode.OK, r1.StatusCode);
        var b1 = await r1.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.FencingGuardResult);
        Assert.NotNull(b1);
        Assert.Equal(1L, b1.CurrentEpoch);

        // 2. US-East Worker takes over after expiry -> Epoch #2
        var r2 = await client.PostAsJsonAsync(
            "/api/v1/cluster/fencing-guard",
            new FencingGuardRequest(partKey, "worker-us-2", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 5_000, NowUnixMs: t0 + 8_000),
            ChronicleJsonContext.Default.FencingGuardRequest);
        Assert.Equal(HttpStatusCode.OK, r2.StatusCode);
        var b2 = await r2.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.FencingGuardResult);
        Assert.NotNull(b2);
        Assert.Equal(2L, b2.CurrentEpoch);

        // 3. Stale APAC Zombie attempts ledger commit with Epoch #1 -> 409 Conflict STALE_FENCING_TOKEN!
        var r3 = await client.PostAsJsonAsync(
            "/api/v1/cluster/fencing-guard",
            new FencingGuardRequest(partKey, "worker-ap-1", "ap-southeast-1", FencingAction.COMMIT_LEDGER, FencingToken: 1, AmountCents: 450_000, NowUnixMs: t0 + 8_100),
            ChronicleJsonContext.Default.FencingGuardRequest);
        Assert.Equal(HttpStatusCode.Conflict, r3.StatusCode);
        var b3 = await r3.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.FencingGuardResult);
        Assert.NotNull(b3);
        Assert.False(b3.Accepted);
        Assert.Equal("STALE_FENCING_TOKEN", b3.ErrorCode);
        Assert.Equal(0L, b3.CommittedDeltaCents);
        Assert.Equal(1, b3.ZombieCommitsRejected);

        // 4. GET partition state returns 200 with exact metrics
        var stateRes = await client.GetAsync($"/api/v1/cluster/partitions/{partKey}");
        Assert.Equal(HttpStatusCode.OK, stateRes.StatusCode);
        var state = await stateRes.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.PartitionFencingState);
        Assert.NotNull(state);
        Assert.Equal(2L, state.CurrentEpoch);
        Assert.Equal(1, state.ZombieCommitsRejected);
    }

    [Fact]
    public async Task PostClusterFencingGuard_SimulateSplitBrain_Returns409WithSingleLegitimateDebit()
    {
        using var client = _factory.CreateClient();
        var partKey = $"SHARD-SB-{Guid.NewGuid():N}";
        var req = new FencingGuardRequest(
            PartitionKey: partKey,
            WorkerId: "worker-us-east-1b",
            Region: "us-east-1",
            Action: FencingAction.SIMULATE_SPLIT_BRAIN,
            AmountCents: 500_000,
            LeaseTtlMs: 10_000,
            NowUnixMs: 1_764_806_400_000L,
            ZombieWorkerId: "worker-ap-southeast-1a",
            ZombieRegion: "ap-southeast-1");

        var res = await client.PostAsJsonAsync("/api/v1/cluster/fencing-guard", req, ChronicleJsonContext.Default.FencingGuardRequest);
        Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);

        var body = await res.Content.ReadFromJsonAsync(ChronicleJsonContext.Default.FencingGuardResult);
        Assert.NotNull(body);
        Assert.Equal("STALE_FENCING_TOKEN", body.ErrorCode);
        Assert.Equal(500_000L, body.CommittedDeltaCents);
        Assert.Equal(2L, body.CurrentEpoch);
        Assert.True(body.QuorumSatisfied);
        Assert.True(body.HashChainValid);
    }

    [Fact]
    public async Task GetClusterPartition_UnknownKey_Returns404()
    {
        using var client = _factory.CreateClient();
        var res = await client.GetAsync($"/api/v1/cluster/partitions/NO-SUCH-{Guid.NewGuid():N}");
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
    }

    [Fact]
    public async Task PostClusterFencingGuard_MissingPartitionKey_Returns400()
    {
        using var client = _factory.CreateClient();
        var res = await client.PostAsJsonAsync(
            "/api/v1/cluster/fencing-guard",
            new FencingGuardRequest("", "w1"),
            ChronicleJsonContext.Default.FencingGuardRequest);
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task JsonResponses_UseCamelCaseSerializationWithoutReflectionFallback()
    {
        using var client = _factory.CreateClient();
        var raw = await client.GetStringAsync("/health");
        using var doc = JsonDocument.Parse(raw);
        Assert.True(doc.RootElement.TryGetProperty("aotSourceGenEnabled", out var aotProp));
        Assert.True(aotProp.GetBoolean());
        Assert.True(doc.RootElement.TryGetProperty("version", out var verProp));
        Assert.Equal("3.0.0", verProp.GetString());
    }
}
