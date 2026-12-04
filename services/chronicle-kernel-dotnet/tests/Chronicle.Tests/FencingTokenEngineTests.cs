using Chronicle.Core;
using Xunit;

namespace Chronicle.Tests;

public sealed class FencingTokenEngineTests
{
    private const long T0 = 1_764_806_400_000L;

    [Fact]
    public void AcquireLease_GrantsEpochOneAndSynchronizesThreeActiveRegions()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        var res = engine.Execute(new FencingGuardRequest(
            PartitionKey: "LEDGER-SHARD-01",
            WorkerId: "worker-ap-southeast-1a",
            Region: "ap-southeast-1",
            Action: FencingAction.ACQUIRE_LEASE,
            LeaseTtlMs: 10_000,
            NowUnixMs: T0));

        Assert.True(res.Accepted);
        Assert.Equal(200, res.HttpStatus);
        Assert.Null(res.ErrorCode);
        Assert.Equal(1L, res.CurrentEpoch);
        Assert.Equal("worker-ap-southeast-1a", res.ActiveLeaderWorkerId);
        Assert.True(res.QuorumSatisfied);
        Assert.Equal(3, res.RegionReplicationStates.Count);
        Assert.All(res.RegionReplicationStates, r => Assert.Equal(1L, r.ReplicatedEpoch));
        Assert.True(res.HashChainValid);
    }

    [Fact]
    public void SameLeaderRenewingBeforeExpiry_ExtendsTtlWithoutIncrementingEpoch()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        var first = engine.Execute(new FencingGuardRequest("PART-RENEW", "w-1", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 10_000, NowUnixMs: T0));
        var renew = engine.Execute(new FencingGuardRequest("PART-RENEW", "w-1", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 10_000, NowUnixMs: T0 + 5_000));

        Assert.True(renew.Accepted);
        Assert.Equal(first.CurrentEpoch, renew.CurrentEpoch);
        Assert.Equal(1L, renew.CurrentEpoch);

        // Lease still valid at T0 + 12_000 because renewal pushed expiry to T0 + 15_000
        var commit = engine.Execute(new FencingGuardRequest("PART-RENEW", "w-1", "us-east-1", FencingAction.COMMIT_LEDGER, FencingToken: 1, AmountCents: 100_000, NowUnixMs: T0 + 12_000));
        Assert.True(commit.Accepted);
        Assert.Equal(200, commit.HttpStatus);
    }

    [Fact]
    public void ContestedLeaseBeforeExpiry_IsRejectedWith409()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        engine.Execute(new FencingGuardRequest("PART-LOCK", "worker-a", "ap-southeast-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 10_000, NowUnixMs: T0));
        var contested = engine.Execute(new FencingGuardRequest("PART-LOCK", "worker-b", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 10_000, NowUnixMs: T0 + 3_000));

        Assert.False(contested.Accepted);
        Assert.Equal(409, contested.HttpStatus);
        Assert.Equal(FencingTokenEngine.LeaseHeldErrorCode, contested.ErrorCode);
        Assert.Equal(1L, contested.CurrentEpoch);
        Assert.Equal("worker-a", contested.ActiveLeaderWorkerId);
    }

    [Fact]
    public void LeaseFailoverAfterExpiry_MonotonicallyIncrementsEpochAcrossRegions()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        var e1 = engine.Execute(new FencingGuardRequest("PART-FAIL", "w-apac", "ap-southeast-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 5_000, NowUnixMs: T0));
        var e2 = engine.Execute(new FencingGuardRequest("PART-FAIL", "w-us", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 5_000, NowUnixMs: T0 + 6_000));
        var e3 = engine.Execute(new FencingGuardRequest("PART-FAIL", "w-eu", "eu-central-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 5_000, NowUnixMs: T0 + 12_000));

        Assert.Equal(1L, e1.CurrentEpoch);
        Assert.Equal(2L, e2.CurrentEpoch);
        Assert.Equal(3L, e3.CurrentEpoch);
        Assert.Equal("eu-central-1", e3.ActiveLeaderRegion);
        Assert.True(e3.QuorumSatisfied);
    }

    [Fact]
    public void StaleZombieWorkerCommit_IsHardRejectedWith409StaleFencingTokenAndZeroMutation()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        // Worker A acquires Epoch #1
        var e1 = engine.Execute(new FencingGuardRequest("LEDGER-01", "worker-ap-1a", "ap-southeast-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 10_000, NowUnixMs: T0));
        Assert.Equal(1L, e1.CurrentEpoch);

        // Worker A pauses 15s -> Worker B takes over Epoch #2 and commits $4,500
        var e2 = engine.Execute(new FencingGuardRequest("LEDGER-01", "worker-us-1b", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 10_000, NowUnixMs: T0 + 15_000));
        Assert.Equal(2L, e2.CurrentEpoch);

        var validCommit = engine.Execute(new FencingGuardRequest("LEDGER-01", "worker-us-1b", "us-east-1", FencingAction.COMMIT_LEDGER, FencingToken: 2, AmountCents: 450_000, NowUnixMs: T0 + 15_050));
        Assert.True(validCommit.Accepted);
        Assert.Equal(450_000L, validCommit.CommittedDeltaCents);

        // Zombie Worker A wakes up and attempts duplicate commit using stale Epoch #1!
        var zombie = engine.Execute(new FencingGuardRequest("LEDGER-01", "worker-ap-1a", "ap-southeast-1", FencingAction.COMMIT_LEDGER, FencingToken: 1, AmountCents: 450_000, NowUnixMs: T0 + 15_120));

        Assert.False(zombie.Accepted);
        Assert.Equal(409, zombie.HttpStatus);
        Assert.Equal(FencingTokenEngine.StaleFencingTokenErrorCode, zombie.ErrorCode);
        Assert.Equal(1L, zombie.SubmittedToken);
        Assert.Equal(2L, zombie.CurrentEpoch);
        Assert.Equal(1, zombie.ZombieCommitsRejected);
        Assert.Equal(450_000L, zombie.CommittedDeltaCents); // Zero duplicate mutation!
        Assert.True(zombie.HashChainValid);
        Assert.Contains(zombie.Events, ev => ev.EventType == "ZombieCommitRejected" && ev.Status == "STALE_FENCING_TOKEN");
    }

    [Fact]
    public void RepeatedZombieAttacks_IncrementRejectionCounterAndPreserveExactLedgerDelta()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        engine.Execute(new FencingGuardRequest("PART-Z3", "w1", "ap-southeast-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 5_000, NowUnixMs: T0));
        engine.Execute(new FencingGuardRequest("PART-Z3", "w2", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 5_000, NowUnixMs: T0 + 6_000));
        engine.Execute(new FencingGuardRequest("PART-Z3", "w3", "eu-central-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 5_000, NowUnixMs: T0 + 12_000));

        var z1 = engine.Execute(new FencingGuardRequest("PART-Z3", "w1", "ap-southeast-1", FencingAction.COMMIT_LEDGER, FencingToken: 1, AmountCents: 100_000, NowUnixMs: T0 + 12_100));
        var z2 = engine.Execute(new FencingGuardRequest("PART-Z3", "w2", "us-east-1", FencingAction.COMMIT_LEDGER, FencingToken: 2, AmountCents: 200_000, NowUnixMs: T0 + 12_200));

        Assert.Equal(409, z1.HttpStatus);
        Assert.Equal(409, z2.HttpStatus);
        Assert.Equal(2, z2.ZombieCommitsRejected);
        Assert.Equal(0L, z2.CommittedDeltaCents);
        Assert.True(z2.HashChainValid);
    }

    [Fact]
    public void FutureFabricatedFencingToken_IsRejectedWith409()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        engine.Execute(new FencingGuardRequest("PART-FUT", "w1", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 10_000, NowUnixMs: T0));
        var bad = engine.Execute(new FencingGuardRequest("PART-FUT", "w-rogue", "us-east-1", FencingAction.COMMIT_LEDGER, FencingToken: 99, AmountCents: 50_000, NowUnixMs: T0 + 100));

        Assert.False(bad.Accepted);
        Assert.Equal(409, bad.HttpStatus);
        Assert.Equal(FencingTokenEngine.FutureTokenErrorCode, bad.ErrorCode);
    }

    [Fact]
    public void CommitAfterLeaseExpiry_IsRejectedWith409LeaseExpired()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        engine.Execute(new FencingGuardRequest("PART-EXP", "w1", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 5_000, NowUnixMs: T0));
        var expired = engine.Execute(new FencingGuardRequest("PART-EXP", "w1", "us-east-1", FencingAction.COMMIT_LEDGER, FencingToken: 1, AmountCents: 50_000, NowUnixMs: T0 + 5_500));

        Assert.False(expired.Accepted);
        Assert.Equal(409, expired.HttpStatus);
        Assert.Equal(FencingTokenEngine.LeaseExpiredErrorCode, expired.ErrorCode);
    }

    [Fact]
    public void IdempotentLeaderCommitRetry_DoesNotDoubleApplyLedgerAmount()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        engine.Execute(new FencingGuardRequest("PART-IDEM", "w1", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 10_000, NowUnixMs: T0));
        var c1 = engine.Execute(new FencingGuardRequest("PART-IDEM", "w1", "us-east-1", FencingAction.COMMIT_LEDGER, FencingToken: 1, IdempotencyKey: "commit-abc", AmountCents: 300_000, NowUnixMs: T0 + 100));
        var c2 = engine.Execute(new FencingGuardRequest("PART-IDEM", "w1", "us-east-1", FencingAction.COMMIT_LEDGER, FencingToken: 1, IdempotencyKey: "commit-abc", AmountCents: 300_000, NowUnixMs: T0 + 200));

        Assert.True(c1.Accepted);
        Assert.True(c2.Accepted);
        Assert.Equal(300_000L, c2.CommittedDeltaCents);
    }

    [Fact]
    public void SimulateSplitBrain_ExecutesFullFailoverCommitAndRejectsZombieWith409()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        var res = engine.Execute(new FencingGuardRequest(
            PartitionKey: "LEDGER-SHARD-APAC-01",
            WorkerId: "worker-us-east-1b",
            Region: "us-east-1",
            Action: FencingAction.SIMULATE_SPLIT_BRAIN,
            AmountCents: 450_000,
            LeaseTtlMs: 10_000,
            NowUnixMs: T0,
            ZombieWorkerId: "worker-ap-southeast-1a",
            ZombieRegion: "ap-southeast-1"));

        Assert.False(res.Accepted);
        Assert.Equal(409, res.HttpStatus);
        Assert.Equal(FencingTokenEngine.StaleFencingTokenErrorCode, res.ErrorCode);
        Assert.Equal(1L, res.SubmittedToken);
        Assert.Equal(2L, res.CurrentEpoch);
        Assert.Equal(2L, res.HighestCommittedToken);
        Assert.Equal("worker-us-east-1b", res.ActiveLeaderWorkerId);
        Assert.Equal(450_000L, res.CommittedDeltaCents);
        Assert.Equal(1, res.ZombieCommitsRejected);
        Assert.True(res.QuorumSatisfied);
        Assert.True(res.HashChainValid);
        Assert.True(res.LeaseTimeline.Count >= 5);
    }

    [Fact]
    public void GetPartitionState_ReturnsNullForUnknownAndSnapshotForActivePartition()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        Assert.Null(engine.GetPartitionState("UNKNOWN-SHARD"));

        engine.Execute(new FencingGuardRequest("SHARD-SNAPSHOT", "w1", "eu-central-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 10_000, NowUnixMs: T0));
        var state = engine.GetPartitionState("SHARD-SNAPSHOT");

        Assert.NotNull(state);
        Assert.Equal(1L, state.CurrentEpoch);
        Assert.Equal("w1", state.LeaderWorkerId);
        Assert.Equal("eu-central-1", state.LeaderRegion);
        Assert.Equal(3, state.Regions.Count);
    }

    [Fact]
    public void InvalidFencingInputs_ThrowValidationExceptions()
    {
        var log = new ImmutableEventLog();
        var engine = new FencingTokenEngine(log);

        Assert.Throws<ArgumentException>(() => engine.Execute(new FencingGuardRequest(
            "PART-ERR", "w1", "us-east-1", FencingAction.COMMIT_LEDGER, FencingToken: null)));

        Assert.Throws<ArgumentOutOfRangeException>(() => engine.Execute(new FencingGuardRequest(
            "PART-ERR", "w1", "us-east-1", FencingAction.ACQUIRE_LEASE, AmountCents: -1)));

        Assert.Throws<ArgumentOutOfRangeException>(() => engine.Execute(new FencingGuardRequest(
            "PART-ERR", "w1", "us-east-1", FencingAction.ACQUIRE_LEASE, LeaseTtlMs: 0)));
    }
}
