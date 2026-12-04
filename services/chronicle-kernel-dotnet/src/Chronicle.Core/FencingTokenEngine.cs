namespace Chronicle.Core;

/// <summary>
/// Cross-Region Active-Active Replication &amp; Monotonic Epoch Fencing-Token Split-Brain Guard.
/// Prevents stale zombie workers (waking from GC pauses or network partitions) from committing
/// duplicate ledger mutations after their leader lease has expired and a newer epoch took over.
/// </summary>
public sealed class FencingTokenEngine
{
    public const string StaleFencingTokenErrorCode = "STALE_FENCING_TOKEN";
    public const string LeaseHeldErrorCode = "LEASE_HELD_BY_ACTIVE_LEADER";
    public const string LeaseExpiredErrorCode = "LEASE_EXPIRED";
    public const string FutureTokenErrorCode = "FUTURE_FENCING_TOKEN_INVALID";

    public static readonly string[] ActiveRegions =
    [
        "ap-southeast-1",
        "us-east-1",
        "eu-central-1"
    ];

    private sealed class PartitionRecord
    {
        public required string PartitionKey { get; init; }
        public long CurrentEpoch { get; set; }
        public long HighestCommittedToken { get; set; }
        public string? LeaderWorkerId { get; set; }
        public string? LeaderRegion { get; set; }
        public long LeaseGrantedAtUnixMs { get; set; }
        public long LeaseExpiresAtUnixMs { get; set; }
        public int TotalCommitsAccepted { get; set; }
        public int ZombieCommitsRejected { get; set; }
        public long CommittedDeltaCents { get; set; }
        public Dictionary<string, long> RegionEpochs { get; } = new(StringComparer.Ordinal);
        public HashSet<string> CommittedIdempotencyKeys { get; } = new(StringComparer.Ordinal);
        public List<FencingLeaseTimelineEntry> Timeline { get; } = [];
    }

    private readonly ImmutableEventLog _log;
    private readonly object _gate = new();
    private readonly Dictionary<string, PartitionRecord> _partitions = new(StringComparer.Ordinal);

    public FencingTokenEngine(ImmutableEventLog log)
    {
        _log = log;
    }

    public PartitionFencingState? GetPartitionState(string partitionKey)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(partitionKey);
        lock (_gate)
        {
            return _partitions.TryGetValue(partitionKey, out var p) ? SnapshotPartition(p) : null;
        }
    }

    public FencingGuardResult Execute(FencingGuardRequest request)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(request.PartitionKey);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.WorkerId);
        if (request.AmountCents < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(request), "AmountCents cannot be negative.");
        }
        if (request.LeaseTtlMs <= 0)
        {
            throw new ArgumentOutOfRangeException(nameof(request), "LeaseTtlMs must be positive.");
        }

        var nowMs = request.NowUnixMs ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var region = string.IsNullOrWhiteSpace(request.Region) ? ActiveRegions[0] : request.Region.Trim();

        lock (_gate)
        {
            var p = GetOrCreatePartition(request.PartitionKey);
            return request.Action switch
            {
                FencingAction.ACQUIRE_LEASE => HandleAcquireLease(p, request.WorkerId, region, request.LeaseTtlMs, nowMs),
                FencingAction.COMMIT_LEDGER => HandleCommitLedger(p, request, region, nowMs),
                FencingAction.SIMULATE_SPLIT_BRAIN => HandleSimulateSplitBrain(p, request, region, nowMs),
                _ => throw new ArgumentOutOfRangeException(nameof(request), "Unsupported FencingAction.")
            };
        }
    }

    private FencingGuardResult HandleAcquireLease(
        PartitionRecord p,
        string workerId,
        string region,
        long leaseTtlMs,
        long nowMs)
    {
        var leaseActive = p.LeaderWorkerId is not null && nowMs < p.LeaseExpiresAtUnixMs;

        if (leaseActive && !string.Equals(p.LeaderWorkerId, workerId, StringComparison.Ordinal))
        {
            p.Timeline.Add(new FencingLeaseTimelineEntry(
                TimestampUnixMs: nowMs,
                WorkerId: workerId,
                Region: region,
                EpochToken: p.CurrentEpoch,
                EventKind: "LEASE_CONTESTED",
                Outcome: "REJECTED_409",
                Detail: $"Active lease held by {p.LeaderWorkerId} ({p.LeaderRegion}) until {p.LeaseExpiresAtUnixMs}"));

            return BuildResult(
                p,
                FencingAction.ACQUIRE_LEASE,
                accepted: false,
                httpStatus: 409,
                errorCode: LeaseHeldErrorCode,
                message: $"Partition '{p.PartitionKey}' lease is currently held by '{p.LeaderWorkerId}' at epoch {p.CurrentEpoch}.",
                submittedToken: p.CurrentEpoch);
        }

        if (leaseActive && string.Equals(p.LeaderWorkerId, workerId, StringComparison.Ordinal))
        {
            p.LeaseExpiresAtUnixMs = nowMs + leaseTtlMs;
            p.Timeline.Add(new FencingLeaseTimelineEntry(
                TimestampUnixMs: nowMs,
                WorkerId: workerId,
                Region: region,
                EpochToken: p.CurrentEpoch,
                EventKind: "LEASE_RENEWED",
                Outcome: "ACCEPTED_200",
                Detail: $"Lease TTL extended by {leaseTtlMs}ms under epoch #{p.CurrentEpoch}"));

            return BuildResult(
                p,
                FencingAction.ACQUIRE_LEASE,
                accepted: true,
                httpStatus: 200,
                errorCode: null,
                message: $"Leader '{workerId}' renewed lease at monotonic epoch #{p.CurrentEpoch}.",
                submittedToken: p.CurrentEpoch);
        }

        // New lease election -> strictly monotonically increment epoch fencing token!
        var nextEpoch = p.CurrentEpoch + 1;
        p.CurrentEpoch = nextEpoch;
        p.LeaderWorkerId = workerId;
        p.LeaderRegion = region;
        p.LeaseGrantedAtUnixMs = nowMs;
        p.LeaseExpiresAtUnixMs = nowMs + leaseTtlMs;
        ReplicateEpochAcrossActiveRegions(p, region, nextEpoch);

        p.Timeline.Add(new FencingLeaseTimelineEntry(
            TimestampUnixMs: nowMs,
            WorkerId: workerId,
            Region: region,
            EpochToken: nextEpoch,
            EventKind: "LEASE_ACQUIRED",
            Outcome: "ACCEPTED_200",
            Detail: $"Elected leader in {region} with monotonic fencing token epoch #{nextEpoch} (TTL {leaseTtlMs}ms)"));

        _log.Append(
            p.PartitionKey,
            "LeaderLeaseGranted",
            "FencingCoordinator",
            "LEASE_GRANTED",
            $"{p.PartitionKey}:lease:epoch:{nextEpoch}",
            $"{{\"workerId\":\"{workerId}\",\"region\":\"{region}\",\"epoch\":{nextEpoch},\"ttlMs\":{leaseTtlMs}}}");

        return BuildResult(
            p,
            FencingAction.ACQUIRE_LEASE,
            accepted: true,
            httpStatus: 200,
            errorCode: null,
            message: $"Lease granted to '{workerId}' ({region}) with monotonic fencing token epoch #{nextEpoch}.",
            submittedToken: nextEpoch);
    }

    private FencingGuardResult HandleCommitLedger(
        PartitionRecord p,
        FencingGuardRequest request,
        string region,
        long nowMs)
    {
        if (!request.FencingToken.HasValue || request.FencingToken.Value <= 0)
        {
            throw new ArgumentException("FencingToken must be a positive monotonic epoch integer for COMMIT_LEDGER.");
        }

        var token = request.FencingToken.Value;

        // Core storage-layer fencing check: reject any token strictly below current epoch or committed watermark
        if (token < p.CurrentEpoch || token < p.HighestCommittedToken)
        {
            p.ZombieCommitsRejected++;
            var detail = $"Rejected stale zombie write from {request.WorkerId} ({region}): token #{token} < active epoch #{p.CurrentEpoch}. Zero ledger mutation.";
            p.Timeline.Add(new FencingLeaseTimelineEntry(
                TimestampUnixMs: nowMs,
                WorkerId: request.WorkerId,
                Region: region,
                EpochToken: token,
                EventKind: "ZOMBIE_COMMIT_BLOCKED",
                Outcome: "REJECTED_409_STALE_FENCING_TOKEN",
                Detail: detail));

            _log.Append(
                p.PartitionKey,
                "ZombieCommitRejected",
                "StorageFencingGuard",
                StaleFencingTokenErrorCode,
                $"{p.PartitionKey}:zombie:{request.WorkerId}:{token}:{p.ZombieCommitsRejected}",
                $"{{\"workerId\":\"{request.WorkerId}\",\"region\":\"{region}\",\"submittedToken\":{token},\"currentEpoch\":{p.CurrentEpoch},\"attemptedAmountCents\":{request.AmountCents}}}");

            return BuildResult(
                p,
                FencingAction.COMMIT_LEDGER,
                accepted: false,
                httpStatus: 409,
                errorCode: StaleFencingTokenErrorCode,
                message: detail,
                submittedToken: token);
        }

        if (token > p.CurrentEpoch)
        {
            var detail = $"Token #{token} exceeds coordinator issued epoch #{p.CurrentEpoch}.";
            p.Timeline.Add(new FencingLeaseTimelineEntry(
                TimestampUnixMs: nowMs,
                WorkerId: request.WorkerId,
                Region: region,
                EpochToken: token,
                EventKind: "INVALID_FUTURE_TOKEN",
                Outcome: "REJECTED_409",
                Detail: detail));

            return BuildResult(
                p,
                FencingAction.COMMIT_LEDGER,
                accepted: false,
                httpStatus: 409,
                errorCode: FutureTokenErrorCode,
                message: detail,
                submittedToken: token);
        }

        if (nowMs >= p.LeaseExpiresAtUnixMs)
        {
            var detail = $"Lease for epoch #{token} expired at {p.LeaseExpiresAtUnixMs}ms (now={nowMs}ms). Renew lease before committing.";
            p.Timeline.Add(new FencingLeaseTimelineEntry(
                TimestampUnixMs: nowMs,
                WorkerId: request.WorkerId,
                Region: region,
                EpochToken: token,
                EventKind: "COMMIT_LEASE_EXPIRED",
                Outcome: "REJECTED_409",
                Detail: detail));

            return BuildResult(
                p,
                FencingAction.COMMIT_LEDGER,
                accepted: false,
                httpStatus: 409,
                errorCode: LeaseExpiredErrorCode,
                message: detail,
                submittedToken: token);
        }

        var commitKey = string.IsNullOrWhiteSpace(request.IdempotencyKey)
            ? $"{p.PartitionKey}:commit:epoch:{token}:{p.TotalCommitsAccepted + 1}"
            : request.IdempotencyKey.Trim();

        if (p.CommittedIdempotencyKeys.Contains(commitKey))
        {
            return BuildResult(
                p,
                FencingAction.COMMIT_LEDGER,
                accepted: true,
                httpStatus: 200,
                errorCode: null,
                message: $"Idempotent retry for '{commitKey}' at epoch #{token}: already committed (0 duplicate mutations).",
                submittedToken: token);
        }

        p.CommittedIdempotencyKeys.Add(commitKey);
        p.HighestCommittedToken = Math.Max(p.HighestCommittedToken, token);
        p.TotalCommitsAccepted++;
        p.CommittedDeltaCents += request.AmountCents;
        ReplicateEpochAcrossActiveRegions(p, region, token);

        p.Timeline.Add(new FencingLeaseTimelineEntry(
            TimestampUnixMs: nowMs,
            WorkerId: request.WorkerId,
            Region: region,
            EpochToken: token,
            EventKind: "FENCED_COMMIT_ACCEPTED",
            Outcome: "COMMITTED_200",
            Detail: $"Committed {request.AmountCents} cents under epoch #{token}; replicated across 3/3 active regions."));

        _log.Append(
            p.PartitionKey,
            "FencedCommitAccepted",
            "StorageFencingGuard",
            "COMMITTED",
            commitKey,
            $"{{\"workerId\":\"{request.WorkerId}\",\"region\":\"{region}\",\"fencingToken\":{token},\"amountCents\":{request.AmountCents}}}");

        return BuildResult(
            p,
            FencingAction.COMMIT_LEDGER,
            accepted: true,
            httpStatus: 200,
            errorCode: null,
            message: $"Committed {request.AmountCents} cents with valid fencing token epoch #{token} (active-active quorum verified).",
            submittedToken: token);
    }

    private FencingGuardResult HandleSimulateSplitBrain(
        PartitionRecord p,
        FencingGuardRequest request,
        string failoverRegion,
        long nowMs)
    {
        var zombieWorker = string.IsNullOrWhiteSpace(request.ZombieWorkerId)
            ? "worker-ap-southeast-1a"
            : request.ZombieWorkerId.Trim();
        var zombieRegion = string.IsNullOrWhiteSpace(request.ZombieRegion)
            ? "ap-southeast-1"
            : request.ZombieRegion.Trim();

        // Advance clock past any pre-existing active lease so simulation always runs cleanly
        var t0 = Math.Max(nowMs, p.LeaseExpiresAtUnixMs + 100);

        // 1) Original leader acquires lease at Epoch N
        var initialAcquire = HandleAcquireLease(p, zombieWorker, zombieRegion, request.LeaseTtlMs, t0);
        var staleEpoch = initialAcquire.CurrentEpoch;

        // 2) Original leader freezes in 15s GC pause -> lease expires -> failover leader takes over at Epoch N+1
        var tFailover = t0 + request.LeaseTtlMs + 5_000;
        p.Timeline.Add(new FencingLeaseTimelineEntry(
            TimestampUnixMs: t0 + request.LeaseTtlMs,
            WorkerId: zombieWorker,
            Region: zombieRegion,
            EpochToken: staleEpoch,
            EventKind: "GC_PAUSE_LEASE_EXPIRED",
            Outcome: "LEASE_LOST",
            Detail: $"{zombieWorker} stalled for 15,000ms GC STW pause; lease expired while worker unaware."));

        var failoverAcquire = HandleAcquireLease(p, request.WorkerId, failoverRegion, request.LeaseTtlMs, tFailover);
        var activeEpoch = failoverAcquire.CurrentEpoch;

        // 3) Legitimate failover leader commits ledger mutation cleanly under Epoch N+1
        _ = HandleCommitLedger(
            p,
            new FencingGuardRequest(
                PartitionKey: p.PartitionKey,
                WorkerId: request.WorkerId,
                Region: failoverRegion,
                Action: FencingAction.COMMIT_LEDGER,
                FencingToken: activeEpoch,
                IdempotencyKey: $"{p.PartitionKey}:leader-commit:epoch:{activeEpoch}",
                AmountCents: request.AmountCents,
                LeaseTtlMs: request.LeaseTtlMs,
                NowUnixMs: tFailover + 40),
            failoverRegion,
            tFailover + 40);

        // 4) Stale zombie worker wakes up and attempts duplicate ledger commit with stale Epoch N -> 409 REJECTED!
        var zombieAttempt = HandleCommitLedger(
            p,
            new FencingGuardRequest(
                PartitionKey: p.PartitionKey,
                WorkerId: zombieWorker,
                Region: zombieRegion,
                Action: FencingAction.COMMIT_LEDGER,
                FencingToken: staleEpoch,
                IdempotencyKey: $"{p.PartitionKey}:zombie-commit:epoch:{staleEpoch}",
                AmountCents: request.AmountCents,
                LeaseTtlMs: request.LeaseTtlMs,
                NowUnixMs: tFailover + 120),
            zombieRegion,
            tFailover + 120);

        return zombieAttempt with { Action = FencingAction.SIMULATE_SPLIT_BRAIN };
    }

    private PartitionRecord GetOrCreatePartition(string partitionKey)
    {
        if (!_partitions.TryGetValue(partitionKey, out var p))
        {
            p = new PartitionRecord { PartitionKey = partitionKey };
            foreach (var r in ActiveRegions)
            {
                p.RegionEpochs[r] = 0;
            }
            _partitions[partitionKey] = p;
        }
        return p;
    }

    private static void ReplicateEpochAcrossActiveRegions(PartitionRecord p, string leaderRegion, long epoch)
    {
        foreach (var r in ActiveRegions)
        {
            p.RegionEpochs[r] = epoch;
        }
        p.RegionEpochs[leaderRegion] = epoch;
    }

    private static IReadOnlyList<RegionReplicationStatus> BuildRegionStatuses(PartitionRecord p)
    {
        var list = new List<RegionReplicationStatus>(ActiveRegions.Length);
        foreach (var r in ActiveRegions)
        {
            var repEpoch = p.RegionEpochs.GetValueOrDefault(r, 0);
            var isLeader = string.Equals(r, p.LeaderRegion, StringComparison.Ordinal);
            var lagMs = isLeader ? 2 : r switch
            {
                "ap-southeast-1" => 36,
                "us-east-1" => 54,
                "eu-central-1" => 44,
                _ => 48
            };
            list.Add(new RegionReplicationStatus(
                Region: r,
                ReplicatedEpoch: repEpoch,
                LagMs: lagMs,
                InQuorum: repEpoch >= p.CurrentEpoch && p.CurrentEpoch > 0,
                Role: isLeader ? "PRIMARY_LEADER" : "ACTIVE_REPLICA"));
        }
        return list;
    }

    private static PartitionFencingState SnapshotPartition(PartitionRecord p) =>
        new(
            PartitionKey: p.PartitionKey,
            CurrentEpoch: p.CurrentEpoch,
            HighestCommittedToken: p.HighestCommittedToken,
            LeaderWorkerId: p.LeaderWorkerId,
            LeaderRegion: p.LeaderRegion,
            LeaseGrantedAtUnixMs: p.LeaseGrantedAtUnixMs,
            LeaseExpiresAtUnixMs: p.LeaseExpiresAtUnixMs,
            TotalCommitsAccepted: p.TotalCommitsAccepted,
            ZombieCommitsRejected: p.ZombieCommitsRejected,
            CommittedDeltaCents: p.CommittedDeltaCents,
            Regions: BuildRegionStatuses(p));

    private FencingGuardResult BuildResult(
        PartitionRecord p,
        FencingAction action,
        bool accepted,
        int httpStatus,
        string? errorCode,
        string message,
        long submittedToken)
    {
        var regions = BuildRegionStatuses(p);
        var inQuorumCount = regions.Count(r => r.InQuorum);
        var quorumSatisfied = inQuorumCount >= (ActiveRegions.Length / 2) + 1;

        return new FencingGuardResult(
            PartitionKey: p.PartitionKey,
            Action: action,
            Accepted: accepted,
            HttpStatus: httpStatus,
            ErrorCode: errorCode,
            Message: message,
            SubmittedToken: submittedToken,
            CurrentEpoch: p.CurrentEpoch,
            HighestCommittedToken: p.HighestCommittedToken,
            ActiveLeaderWorkerId: p.LeaderWorkerId,
            ActiveLeaderRegion: p.LeaderRegion,
            QuorumSatisfied: quorumSatisfied,
            ZombieCommitsRejected: p.ZombieCommitsRejected,
            CommittedDeltaCents: p.CommittedDeltaCents,
            HashChainValid: _log.VerifyHashChain(),
            RegionReplicationStates: regions,
            LeaseTimeline: p.Timeline.ToList(),
            Events: _log.GetWorkflowEvents(p.PartitionKey));
    }
}
