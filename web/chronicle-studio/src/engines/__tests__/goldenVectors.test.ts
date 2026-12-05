import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ChronicleRuntime,
  GENESIS_HASH,
  computeEventHash,
  sha256Hex,
  simulateHybridCacheStampede,
  verifyHashChain,
} from "../chronicleEngine";
import {
  computeDecorrelatedJitterSchedule,
  computeReplayStateProjection,
  evaluateIdempotencyFenceSequence,
  evaluateWorkflowDeterminism,
  mixUint32,
  type DeterminismCheckRequest,
  type IdempotencyFenceOperation,
} from "../durableParityEngine";
import {
  DurableTimerRuntime,
  FencingTokenRuntime,
  computeWheelPosition,
  type MisfirePolicy,
} from "../timersFencingEngine";

const REPO_ROOT = resolve(process.cwd(), "../..");
const GOLDEN_PATH = resolve(REPO_ROOT, "tests/golden_vectors.json");

interface GoldenVectors {
  schemaVersion: string;
  genesisHash: string;
  hashChainVectors: Array<{
    seqId: number;
    workflowId: string;
    eventType: "WorkflowStarted" | "ActivityCompleted" | "WorkerCrashed";
    stepName: string;
    status: string;
    idempotencyKey: string;
    payloadJson: string;
    prevHash: string;
    timestampIso: string;
    expectedSha256: string;
  }>;
  replayStateHashVectors: Array<{
    id: string;
    workflowId: string;
    finalStatus: string;
    completedSteps: string[];
    compensatedSteps: string[];
    balanceCents: number;
    reservedCents: number;
    sideEffectCount: number;
    headEventHash: string;
    expectedReplayStateHash: string;
  }>;
  sagaExecutionVectors: Array<{
    id: string;
    workflowId: string;
    accountId: string;
    merchantId: string;
    amountCents: number;
    crashAtStep?: number;
    poisonFaultAtStep?: number;
    expectedCrashStatus?: string;
    expectedCrashLiveSteps?: number;
    expectedReplayStatus?: string;
    expectedReplayReplayedSteps?: number;
    expectedReplayLiveSteps?: number;
    expectedFinalSideEffects?: number;
    expectedStatus?: string;
    expectedCompensations?: string[];
    expectedFinalBalanceCents: number;
    expectedFinalReservedCents: number;
    expectedOutboxTopic?: string;
  }>;
  decorrelatedJitterVectors: Array<{
    baseMs: number;
    capMs: number;
    maxAttempts: number;
    seed: number;
    totalCumulativeMs: number;
    steps: Array<{
      attempt: number;
      upperBoundMs: number;
      delayMs: number;
      cumulativeMs: number;
    }>;
  }>;
  nonDeterminismPatchVectors: Array<
    DeterminismCheckRequest & {
      id: string;
      expectedCompatible: boolean;
      expectedCode: string;
      expectedMismatchIndex: number;
      expectedStep?: string | null;
      actualStep?: string | null;
      expectedResolvedVersion?: number;
      expectedViolatingChangeId?: string;
    }
  >;
  idempotencyFenceVectors: {
    operations: IdempotencyFenceOperation[];
    expectedDecisions: Array<{
      httpStatus: number;
      outcome: string;
      sideEffectExecuted: boolean;
      cumulativeSideEffects: number;
      payloadSha256: string;
    }>;
  };
  timerWheelVectors: {
    wheelPositionChecks: Array<{
      fireAt: number;
      base: number;
      slots: number;
      tickSec: number;
      expectedSlot: number;
      expectedRound: number;
    }>;
    misfirePolicies: Array<{
      policy: MisfirePolicy;
      cron: string;
      baseUnix: number;
      outageSec: number;
      expectedDue: number;
      expectedFired: number;
      expectedSkipped: number;
    }>;
  };
  fencingSplitBrainVectors: {
    partitionKey: string;
    zombieWorkerId: string;
    zombieRegion: string;
    failoverWorkerId: string;
    failoverRegion: string;
    amountCents: number;
    leaseTtlMs: number;
    nowUnixMs: number;
    expectedHttpStatus: number;
    expectedErrorCode: string;
    expectedSubmittedToken: number;
    expectedCurrentEpoch: number;
    expectedZombieCommitsRejected: number;
    expectedCommittedDeltaCents: number;
    expectedQuorumSatisfied: boolean;
  };
  hybridCacheStampedeVectors: Array<{
    concurrentRequests: number;
    originLatencyMs: number;
    expectedNaiveDbHits: number;
    expectedHybridDbHits: number;
    expectedCoalesced: number;
    expectedNaiveP99Ms: number;
    expectedHybridP99Ms: number;
    expectedNaiveAllocKb: number;
    expectedHybridAllocKb: number;
  }>;
}

const VECTORS = JSON.parse(readFileSync(GOLDEN_PATH, "utf8")) as GoldenVectors;

describe("Shared tests/golden_vectors.json Cross-Language Parity (.NET 10 <-> TS)", () => {
  it("loads shared golden_vectors.json with expected v11 schema & genesis hash", () => {
    expect(VECTORS.schemaVersion).toBe("chronicle-golden-vectors-v11.0");
    expect(VECTORS.genesisHash).toBe(GENESIS_HASH);
  });

  describe("1. Canonical SHA-256 Hash Chain & Tamper Detection", () => {
    for (const v of VECTORS.hashChainVectors) {
      it(`matches canonical SHA-256 digest for seq #${v.seqId} (${v.stepName})`, () => {
        const computed = computeEventHash({
          seqId: v.seqId,
          workflowId: v.workflowId,
          eventType: v.eventType,
          stepName: v.stepName,
          status: v.status,
          idempotencyKey: v.idempotencyKey,
          payloadJson: v.payloadJson,
          prevHash: v.prevHash,
          timestampIso: v.timestampIso,
        });
        expect(computed).toBe(v.expectedSha256);
      });
    }

    it("detects single-byte payload tamper across chained golden events", () => {
      const chain = VECTORS.hashChainVectors.map((v) => ({
        seqId: v.seqId,
        workflowId: v.workflowId,
        eventType: v.eventType,
        stepName: v.stepName,
        status: v.status,
        idempotencyKey: v.idempotencyKey,
        payloadJson: v.payloadJson,
        prevHash: v.prevHash,
        sha256Hash: v.expectedSha256,
        timestampIso: v.timestampIso,
      }));
      expect(verifyHashChain(chain).valid).toBe(true);
      chain[1] = { ...chain[1], payloadJson: '{"step":1,"accountId":"ACC-CONCUNG-01","amountCents":450001}' };
      const audit = verifyHashChain(chain);
      expect(audit.valid).toBe(false);
      expect(audit.brokenAtSeqId).toBe(2);
    });
  });

  describe("2. Deterministic Event-History Replay State Hash", () => {
    for (const v of VECTORS.replayStateHashVectors) {
      it(`computes exact replayStateHash for ${v.id}`, () => {
        const proj = computeReplayStateProjection({
          workflowId: v.workflowId,
          finalStatus: v.finalStatus,
          completedSteps: v.completedSteps,
          compensatedSteps: v.compensatedSteps,
          balanceCents: v.balanceCents,
          reservedCents: v.reservedCents,
          sideEffectCount: v.sideEffectCount,
          headEventHash: v.headEventHash,
        });
        expect(proj.replayStateHash).toBe(v.expectedReplayStateHash);
      });
    }

    it("produces distinct replayStateHash if balance or sideEffectCount drifts by 1", () => {
      const base = VECTORS.replayStateHashVectors[0];
      const driftedBalance = computeReplayStateProjection({ ...base, balanceCents: base.balanceCents - 1 });
      const driftedSideEffects = computeReplayStateProjection({ ...base, sideEffectCount: base.sideEffectCount + 1 });
      expect(driftedBalance.replayStateHash).not.toBe(base.expectedReplayStateHash);
      expect(driftedSideEffects.replayStateHash).not.toBe(base.expectedReplayStateHash);
    });
  });

  describe("3. Saga Crash-Replay Idempotency & Strict LIFO Compensation", () => {
    it("matches crash-step3-then-replay-zero-dup golden vector", () => {
      const v = VECTORS.sagaExecutionVectors[0];
      const rt = new ChronicleRuntime();
      const crashed = rt.executeOrReplay({
        workflowId: v.workflowId,
        accountId: v.accountId,
        merchantId: v.merchantId,
        amountCents: v.amountCents,
        crashAtStep: v.crashAtStep,
      });
      expect(crashed.finalStatus).toBe(v.expectedCrashStatus);
      expect(crashed.stepsExecutedLive).toBe(v.expectedCrashLiveSteps);

      const recovered = rt.executeOrReplay({
        workflowId: v.workflowId,
        accountId: v.accountId,
        merchantId: v.merchantId,
        amountCents: v.amountCents,
      });
      expect(recovered.finalStatus).toBe(v.expectedReplayStatus);
      expect(recovered.stepsReplayedFromLog).toBe(v.expectedReplayReplayedSteps);
      expect(recovered.stepsExecutedLive).toBe(v.expectedReplayLiveSteps);
      expect(recovered.sideEffectCount).toBe(v.expectedFinalSideEffects);
      expect(recovered.account.balanceCents).toBe(v.expectedFinalBalanceCents);
      expect(recovered.account.reservedCents).toBe(v.expectedFinalReservedCents);
      expect(recovered.hashChainValid).toBe(true);
    });

    for (const v of VECTORS.sagaExecutionVectors.slice(1)) {
      it(`matches LIFO compensation golden vector ${v.id}`, () => {
        const rt = new ChronicleRuntime();
        const res = rt.executeOrReplay({
          workflowId: v.workflowId,
          accountId: v.accountId,
          merchantId: v.merchantId,
          amountCents: v.amountCents,
          poisonFaultAtStep: v.poisonFaultAtStep,
        });
        const actualComps = res.events
          .filter((e) => e.eventType === "CompensationCompleted")
          .map((e) => e.stepName);
        expect(res.finalStatus).toBe(v.expectedStatus);
        expect(actualComps).toEqual(v.expectedCompensations);
        expect(res.account.balanceCents).toBe(v.expectedFinalBalanceCents);
        expect(res.account.reservedCents).toBe(v.expectedFinalReservedCents);
        expect(res.outbox.some((m) => m.topic === v.expectedOutboxTopic)).toBe(true);
        expect(res.hashChainValid).toBe(true);
      });
    }
  });

  describe("4. Exponential Backoff with Decorrelated Jitter Retry Schedule", () => {
    for (const v of VECTORS.decorrelatedJitterVectors) {
      it(`matches decorrelated jitter vector (base=${v.baseMs}, cap=${v.capMs}, seed=${v.seed})`, () => {
        const res = computeDecorrelatedJitterSchedule(v.baseMs, v.capMs, v.maxAttempts, v.seed);
        expect(res.totalCumulativeMs).toBe(v.totalCumulativeMs);
        expect(res.steps).toEqual(v.steps);
      });

      for (const st of v.steps) {
        it(`keeps attempt #${st.attempt} (seed=${v.seed}) strictly within [${v.baseMs}, ${v.capMs}]`, () => {
          expect(st.delayMs).toBeGreaterThanOrEqual(v.baseMs);
          expect(st.delayMs).toBeLessThanOrEqual(v.capMs);
          expect(st.delayMs).toBeLessThanOrEqual(st.upperBoundMs);
        });
      }
    }

    it("validates decorrelated jitter input bounds and uint32 mixing determinism", () => {
      expect(mixUint32(424242, 1)).toBe(mixUint32(424242, 1));
      expect(mixUint32(424242, 1)).not.toBe(mixUint32(424242, 2));
      expect(() => computeDecorrelatedJitterSchedule(0, 1000, 3, 1)).toThrow();
      expect(() => computeDecorrelatedJitterSchedule(500, 100, 3, 1)).toThrow();
      expect(() => computeDecorrelatedJitterSchedule(100, 1000, 0, 1)).toThrow();
      expect(() => computeDecorrelatedJitterSchedule(100, 1000, 65, 1)).toThrow();
    });
  });

  describe("5. Non-Determinism Version-Patch Detection", () => {
    for (const v of VECTORS.nonDeterminismPatchVectors) {
      it(`evaluates workflow determinism vector: ${v.id}`, () => {
        const res = evaluateWorkflowDeterminism({
          recordedSteps: v.recordedSteps,
          candidateSteps: v.candidateSteps,
          recordedPatches: v.recordedPatches,
          patchDeclarations: v.patchDeclarations,
        });
        expect(res.compatible).toBe(v.expectedCompatible);
        expect(res.code).toBe(v.expectedCode);
        expect(res.mismatchIndex).toBe(v.expectedMismatchIndex);
        if (v.expectedStep !== undefined) expect(res.expectedStep).toBe(v.expectedStep);
        if (v.actualStep !== undefined) expect(res.actualStep).toBe(v.actualStep);
        if (v.expectedResolvedVersion !== undefined) expect(res.resolvedVersion).toBe(v.expectedResolvedVersion);
        if (v.expectedViolatingChangeId !== undefined) expect(res.violatingChangeId).toBe(v.expectedViolatingChangeId);
      });
    }

    it("resolves brand-new workflow execution to maxSupported patch version", () => {
      const res = evaluateWorkflowDeterminism({
        recordedSteps: [],
        candidateSteps: ["ReserveFunds", "FraudScore", "KycSanctionsCheck"],
        recordedPatches: {},
        patchDeclarations: [{ changeId: "kyc-v2", minSupported: -1, maxSupported: 2 }],
      });
      expect(res.compatible).toBe(true);
      expect(res.code).toBe("COMPATIBLE_PATCHED_BRANCH");
      expect(res.resolvedVersion).toBe(2);
    });

    it("rejects legacy history when minSupported retires DEFAULT_VERSION (-1)", () => {
      const res = evaluateWorkflowDeterminism({
        recordedSteps: ["ReserveFunds"],
        candidateSteps: ["ReserveFunds"],
        recordedPatches: {},
        patchDeclarations: [{ changeId: "kyc-v2", minSupported: 1, maxSupported: 2 }],
      });
      expect(res.compatible).toBe(false);
      expect(res.code).toBe("UNSUPPORTED_VERSION_ERROR");
      expect(res.resolvedVersion).toBe(-1);
    });
  });

  describe("6. Idempotency-Key Deduplication Fence Guarantee", () => {
    const decisions = evaluateIdempotencyFenceSequence(VECTORS.idempotencyFenceVectors.operations);

    VECTORS.idempotencyFenceVectors.expectedDecisions.forEach((expected, idx) => {
      it(`enforces idempotency fence step #${idx + 1} (${expected.outcome})`, () => {
        const d = decisions[idx];
        expect(d.httpStatus).toBe(expected.httpStatus);
        expect(d.outcome).toBe(expected.outcome);
        expect(d.sideEffectExecuted).toBe(expected.sideEffectExecuted);
        expect(d.cumulativeSideEffects).toBe(expected.cumulativeSideEffects);
        expect(d.payloadSha256).toBe(expected.payloadSha256);
      });
    });

    it("isolates identical idempotency keys cleanly across distinct tenants", () => {
      const ops: IdempotencyFenceOperation[] = [
        { tenantId: "TENANT-A", idempotencyKey: "K-1", payloadJson: '{"v":1}', nowUnixSeconds: 1000, ttlSeconds: 60 },
        { tenantId: "TENANT-B", idempotencyKey: "K-1", payloadJson: '{"v":1}', nowUnixSeconds: 1005, ttlSeconds: 60 },
      ];
      const out = evaluateIdempotencyFenceSequence(ops);
      expect(out[0].httpStatus).toBe(201);
      expect(out[1].httpStatus).toBe(201);
      expect(out[1].cumulativeSideEffects).toBe(2);
      expect(out[0].payloadSha256).toBe(sha256Hex('{"v":1}'));
    });
  });

  describe("7. Durable Timer Wheel O(1) Hashed-Bucket & Cron Misfire Parity", () => {
    for (const c of VECTORS.timerWheelVectors.wheelPositionChecks) {
      it(`maps fireAt=${c.fireAt} to slot=${c.expectedSlot} round=${c.expectedRound}`, () => {
        const pos = computeWheelPosition(c.fireAt, c.base, c.slots, c.tickSec);
        expect(pos.wheelSlot).toBe(c.expectedSlot);
        expect(pos.wheelRound).toBe(c.expectedRound);
      });
    }

    for (const m of VECTORS.timerWheelVectors.misfirePolicies) {
      it(`matches cron misfire policy ${m.policy} & prevents duplicate replay`, () => {
        const rt = new DurableTimerRuntime();
        const opts = {
          workflowId: `GV-TIMER-${m.policy}`,
          timerId: `CRON-${m.policy}`,
          cronExpression: m.cron,
          misfirePolicy: m.policy,
          scheduledAtUnixSeconds: m.baseUnix,
          sleepDurationSeconds: 300,
          outageDurationSeconds: m.outageSec,
          currentTimeUnixSeconds: m.baseUnix + m.outageSec,
          simulateSigkillDuringSleep: true,
        };
        const first = rt.scheduleAndReplay(opts);
        expect(first.dueOccurrencesCount).toBe(m.expectedDue);
        expect(first.firedCount).toBe(m.expectedFired);
        expect(first.skippedCount).toBe(m.expectedSkipped);

        const second = rt.scheduleAndReplay(opts);
        expect(second.firedCount).toBe(0);
        expect(second.duplicateFiresPrevented).toBe(first.firedCount);
      });
    }
  });

  describe("8. Monotonic Epoch Fencing Split-Brain Guard (409) & HybridCache Coalescing", () => {
    it("matches split-brain 409 STALE_FENCING_TOKEN golden vector", () => {
      const v = VECTORS.fencingSplitBrainVectors;
      const rt = new FencingTokenRuntime();
      const res = rt.execute({
        partitionKey: v.partitionKey,
        workerId: v.failoverWorkerId,
        region: v.failoverRegion,
        action: "SIMULATE_SPLIT_BRAIN",
        amountCents: v.amountCents,
        leaseTtlMs: v.leaseTtlMs,
        nowUnixMs: v.nowUnixMs,
        zombieWorkerId: v.zombieWorkerId,
        zombieRegion: v.zombieRegion,
      });
      expect(res.accepted).toBe(false);
      expect(res.httpStatus).toBe(v.expectedHttpStatus);
      expect(res.errorCode).toBe(v.expectedErrorCode);
      expect(res.submittedToken).toBe(v.expectedSubmittedToken);
      expect(res.currentEpoch).toBe(v.expectedCurrentEpoch);
      expect(res.zombieCommitsRejected).toBe(v.expectedZombieCommitsRejected);
      expect(res.committedDeltaCents).toBe(v.expectedCommittedDeltaCents);
      expect(res.quorumSatisfied).toBe(v.expectedQuorumSatisfied);
    });

    for (const h of VECTORS.hybridCacheStampedeVectors) {
      it(`matches HybridCache single-flight coalescing vector (N=${h.concurrentRequests}, db=${h.originLatencyMs}ms)`, () => {
        const m = simulateHybridCacheStampede(h.concurrentRequests, h.originLatencyMs);
        expect(m.naiveDbHits).toBe(h.expectedNaiveDbHits);
        expect(m.hybridDbHits).toBe(h.expectedHybridDbHits);
        expect(m.coalescedRequests).toBe(h.expectedCoalesced);
        expect(m.naiveP99Ms).toBe(h.expectedNaiveP99Ms);
        expect(m.hybridP99Ms).toBe(h.expectedHybridP99Ms);
        expect(m.naiveAllocKb).toBe(h.expectedNaiveAllocKb);
        expect(m.hybridAllocKb).toBe(h.expectedHybridAllocKb);
      });
    }
  });
});
