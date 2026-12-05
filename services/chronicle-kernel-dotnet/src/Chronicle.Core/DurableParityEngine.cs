using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Chronicle.Core;

public sealed record ReplayStateProjection(
    string WorkflowId,
    string FinalStatus,
    IReadOnlyList<string> CompletedSteps,
    IReadOnlyList<string> CompensatedSteps,
    long BalanceCents,
    long ReservedCents,
    int SideEffectCount,
    string HeadEventHash,
    string ReplayStateHash);

public sealed record RetryBackoffStep(
    int Attempt,
    int UpperBoundMs,
    int DelayMs,
    int CumulativeMs);

public sealed record DecorrelatedJitterScheduleResult(
    int BaseMs,
    int CapMs,
    int MaxAttempts,
    uint Seed,
    int TotalCumulativeMs,
    IReadOnlyList<RetryBackoffStep> Steps);

public sealed record PatchVersionDeclaration(
    string ChangeId,
    int MinSupported,
    int MaxSupported);

public sealed record DeterminismCheckRequest(
    IReadOnlyList<string> RecordedSteps,
    IReadOnlyList<string> CandidateSteps,
    IReadOnlyDictionary<string, int> RecordedPatches,
    IReadOnlyList<PatchVersionDeclaration> PatchDeclarations);

public sealed record DeterminismCheckResult(
    bool Compatible,
    string Code,
    int MismatchIndex,
    string? ExpectedStep,
    string? ActualStep,
    string? ViolatingChangeId,
    int? ResolvedVersion,
    string Action);

public sealed record IdempotencyFenceOperation(
    string TenantId,
    string IdempotencyKey,
    string PayloadJson,
    long NowUnixSeconds,
    long TtlSeconds);

public sealed record IdempotencyFenceDecision(
    string TenantId,
    string IdempotencyKey,
    string PayloadSha256,
    int HttpStatus,
    string Outcome,
    bool SideEffectExecuted,
    int CumulativeSideEffects);

public sealed record DeterministicHybridStampedeMetrics(
    int ConcurrentRequests,
    int NaiveDbHits,
    int HybridDbHits,
    int CoalescedRequests,
    double NaiveP99Ms,
    double HybridP99Ms,
    int NaiveAllocKb,
    int HybridAllocKb);

/// <summary>
/// Cross-language deterministic parity kernel verified bit-for-bit against
/// Chronicle Studio TypeScript via tests/golden_vectors.json.
/// </summary>
public static class DurableParityEngine
{
    public const int DefaultPatchVersion = -1;

    public static string Sha256Hex(string input)
    {
        Span<byte> digest = stackalloc byte[32];
        SHA256.HashData(Encoding.UTF8.GetBytes(input), digest);
        return Convert.ToHexStringLower(digest);
    }

    public static ReplayStateProjection ComputeReplayStateProjection(
        string workflowId,
        string finalStatus,
        IReadOnlyList<string> completedSteps,
        IReadOnlyList<string> compensatedSteps,
        long balanceCents,
        long reservedCents,
        int sideEffectCount,
        string headEventHash)
    {
        var completedCsv = string.Join(',', completedSteps);
        var compensatedCsv = string.Join(',', compensatedSteps);
        var canonical = string.Create(
            CultureInfo.InvariantCulture,
            $"{workflowId}|{finalStatus}|{completedCsv}|{compensatedCsv}|{balanceCents}|{reservedCents}|{sideEffectCount}|{headEventHash}");

        return new ReplayStateProjection(
            WorkflowId: workflowId,
            FinalStatus: finalStatus,
            CompletedSteps: completedSteps,
            CompensatedSteps: compensatedSteps,
            BalanceCents: balanceCents,
            ReservedCents: reservedCents,
            SideEffectCount: sideEffectCount,
            HeadEventHash: headEventHash,
            ReplayStateHash: Sha256Hex(canonical));
    }

    public static uint MixUint32(uint seed, int attempt)
    {
        var h = seed ^ unchecked((uint)attempt * 0x9E3779B9u);
        h ^= h >> 16;
        h = unchecked(h * 0x85EBCA6Bu);
        h ^= h >> 13;
        h = unchecked(h * 0xC2B2AE35u);
        h ^= h >> 16;
        return h;
    }

    public static DecorrelatedJitterScheduleResult ComputeDecorrelatedJitterSchedule(
        int baseMs,
        int capMs,
        int maxAttempts,
        uint seed)
    {
        if (baseMs <= 0) throw new ArgumentOutOfRangeException(nameof(baseMs), "baseMs must be > 0.");
        if (capMs < baseMs) throw new ArgumentOutOfRangeException(nameof(capMs), "capMs must be >= baseMs.");
        if (maxAttempts <= 0 || maxAttempts > 64)
            throw new ArgumentOutOfRangeException(nameof(maxAttempts), "maxAttempts must be in [1..64].");

        var steps = new List<RetryBackoffStep>(maxAttempts);
        var prevSleep = baseMs;
        var cumulative = 0;

        for (var attempt = 1; attempt <= maxAttempts; attempt++)
        {
            var upper = Math.Min(capMs, prevSleep * 3);
            var span = Math.Max(1, upper - baseMs + 1);
            var rnd = MixUint32(seed, attempt);
            var delay = baseMs + (int)(rnd % (uint)span);
            cumulative += delay;
            prevSleep = delay;
            steps.Add(new RetryBackoffStep(attempt, upper, delay, cumulative));
        }

        return new DecorrelatedJitterScheduleResult(
            BaseMs: baseMs,
            CapMs: capMs,
            MaxAttempts: maxAttempts,
            Seed: seed,
            TotalCumulativeMs: cumulative,
            Steps: steps);
    }

    public static DeterminismCheckResult EvaluateWorkflowDeterminism(DeterminismCheckRequest request)
    {
        var hasLegacyPatch = false;
        var hasActivePatch = false;
        int? lastResolvedVersion = null;

        foreach (var decl in request.PatchDeclarations)
        {
            if (request.RecordedPatches.TryGetValue(decl.ChangeId, out var recordedVersion))
            {
                if (recordedVersion < decl.MinSupported || recordedVersion > decl.MaxSupported)
                {
                    return new DeterminismCheckResult(
                        Compatible: false,
                        Code: "UNSUPPORTED_VERSION_ERROR",
                        MismatchIndex: -1,
                        ExpectedStep: null,
                        ActualStep: null,
                        ViolatingChangeId: decl.ChangeId,
                        ResolvedVersion: recordedVersion,
                        Action: "FAIL_WORKFLOW_TASK_UNSUPPORTED_PATCH");
                }
                hasActivePatch = true;
                lastResolvedVersion = recordedVersion;
            }
            else if (request.RecordedSteps.Count > 0)
            {
                if (DefaultPatchVersion < decl.MinSupported)
                {
                    return new DeterminismCheckResult(
                        Compatible: false,
                        Code: "UNSUPPORTED_VERSION_ERROR",
                        MismatchIndex: -1,
                        ExpectedStep: null,
                        ActualStep: null,
                        ViolatingChangeId: decl.ChangeId,
                        ResolvedVersion: DefaultPatchVersion,
                        Action: "FAIL_WORKFLOW_TASK_LEGACY_RETIRED");
                }
                hasLegacyPatch = true;
                lastResolvedVersion = DefaultPatchVersion;
            }
            else
            {
                hasActivePatch = true;
                lastResolvedVersion = decl.MaxSupported;
            }
        }

        var sharedLen = Math.Min(request.RecordedSteps.Count, request.CandidateSteps.Count);
        for (var i = 0; i < sharedLen; i++)
        {
            if (!string.Equals(request.RecordedSteps[i], request.CandidateSteps[i], StringComparison.Ordinal))
            {
                return new DeterminismCheckResult(
                    Compatible: false,
                    Code: "NON_DETERMINISM_ERROR",
                    MismatchIndex: i,
                    ExpectedStep: request.RecordedSteps[i],
                    ActualStep: request.CandidateSteps[i],
                    ViolatingChangeId: null,
                    ResolvedVersion: lastResolvedVersion,
                    Action: "FAIL_WORKFLOW_TASK_AND_ALERT");
            }
        }

        if (request.CandidateSteps.Count < request.RecordedSteps.Count)
        {
            return new DeterminismCheckResult(
                Compatible: false,
                Code: "HISTORY_TRUNCATION_ERROR",
                MismatchIndex: request.CandidateSteps.Count,
                ExpectedStep: request.RecordedSteps[request.CandidateSteps.Count],
                ActualStep: "<EOF>",
                ViolatingChangeId: null,
                ResolvedVersion: lastResolvedVersion,
                Action: "FAIL_WORKFLOW_TASK_AND_ALERT");
        }

        var code = hasLegacyPatch
            ? "COMPATIBLE_LEGACY_BRANCH"
            : hasActivePatch
                ? "COMPATIBLE_PATCHED_BRANCH"
                : "DETERMINISTIC_OK";

        return new DeterminismCheckResult(
            Compatible: true,
            Code: code,
            MismatchIndex: -1,
            ExpectedStep: null,
            ActualStep: null,
            ViolatingChangeId: null,
            ResolvedVersion: lastResolvedVersion,
            Action: "CONTINUE_DETERMINISTIC_REPLAY");
    }

    public static IReadOnlyList<IdempotencyFenceDecision> EvaluateIdempotencyFenceSequence(
        IReadOnlyList<IdempotencyFenceOperation> operations)
    {
        var seen = new Dictionary<string, (string PayloadSha256, long ExpiresAtUnix)>(StringComparer.Ordinal);
        var decisions = new List<IdempotencyFenceDecision>(operations.Count);
        var cumulativeSideEffects = 0;

        foreach (var op in operations)
        {
            var compositeKey = $"{op.TenantId}:{op.IdempotencyKey}";
            var payloadHash = Sha256Hex(op.PayloadJson);

            if (!seen.TryGetValue(compositeKey, out var entry) || op.NowUnixSeconds >= entry.ExpiresAtUnix)
            {
                var wasExpired = seen.ContainsKey(compositeKey);
                seen[compositeKey] = (payloadHash, op.NowUnixSeconds + op.TtlSeconds);
                cumulativeSideEffects++;
                decisions.Add(new IdempotencyFenceDecision(
                    TenantId: op.TenantId,
                    IdempotencyKey: op.IdempotencyKey,
                    PayloadSha256: payloadHash,
                    HttpStatus: 201,
                    Outcome: wasExpired ? "CREATED_AFTER_TTL_EXPIRY" : "CREATED_AND_COMMITTED",
                    SideEffectExecuted: true,
                    CumulativeSideEffects: cumulativeSideEffects));
            }
            else if (string.Equals(entry.PayloadSha256, payloadHash, StringComparison.Ordinal))
            {
                decisions.Add(new IdempotencyFenceDecision(
                    TenantId: op.TenantId,
                    IdempotencyKey: op.IdempotencyKey,
                    PayloadSha256: payloadHash,
                    HttpStatus: 200,
                    Outcome: "IDEMPOTENT_REPLAY_HIT",
                    SideEffectExecuted: false,
                    CumulativeSideEffects: cumulativeSideEffects));
            }
            else
            {
                decisions.Add(new IdempotencyFenceDecision(
                    TenantId: op.TenantId,
                    IdempotencyKey: op.IdempotencyKey,
                    PayloadSha256: payloadHash,
                    HttpStatus: 422,
                    Outcome: "IDEMPOTENCY_PAYLOAD_MISMATCH",
                    SideEffectExecuted: false,
                    CumulativeSideEffects: cumulativeSideEffects));
            }
        }

        return decisions;
    }

    public static DeterministicHybridStampedeMetrics ComputeHybridCacheStampedeMetrics(
        int concurrentRequests,
        int originLatencyMs)
    {
        var n = Math.Clamp(concurrentRequests, 16, 2000);
        var dbMs = Math.Clamp(originLatencyMs, 4, 120);
        var contentionFactor = 1.0 + (n / 32.0) * 1.45;
        var naiveP99 = Math.Round(dbMs * contentionFactor, 1, MidpointRounding.AwayFromZero);
        var hybridP99 = Math.Round(dbMs + 1.4 + Math.Log2(n) * 0.22, 1, MidpointRounding.AwayFromZero);

        return new DeterministicHybridStampedeMetrics(
            ConcurrentRequests: n,
            NaiveDbHits: n,
            HybridDbHits: 1,
            CoalescedRequests: n - 1,
            NaiveP99Ms: naiveP99,
            HybridP99Ms: hybridP99,
            NaiveAllocKb: (int)Math.Round(n * 4.8, MidpointRounding.AwayFromZero),
            HybridAllocKb: (int)Math.Round(6.4 + n * 0.08, MidpointRounding.AwayFromZero));
    }
}
