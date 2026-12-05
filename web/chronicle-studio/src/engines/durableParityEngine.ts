import { sha256Hex } from "./chronicleEngine";

export const DEFAULT_PATCH_VERSION = -1;

export interface ReplayStateProjection {
  workflowId: string;
  finalStatus: string;
  completedSteps: string[];
  compensatedSteps: string[];
  balanceCents: number;
  reservedCents: number;
  sideEffectCount: number;
  headEventHash: string;
  replayStateHash: string;
}

export interface RetryBackoffStep {
  attempt: number;
  upperBoundMs: number;
  delayMs: number;
  cumulativeMs: number;
}

export interface DecorrelatedJitterScheduleResult {
  baseMs: number;
  capMs: number;
  maxAttempts: number;
  seed: number;
  totalCumulativeMs: number;
  steps: RetryBackoffStep[];
}

export interface PatchVersionDeclaration {
  changeId: string;
  minSupported: number;
  maxSupported: number;
}

export interface DeterminismCheckRequest {
  recordedSteps: string[];
  candidateSteps: string[];
  recordedPatches: Record<string, number>;
  patchDeclarations: PatchVersionDeclaration[];
}

export interface DeterminismCheckResult {
  compatible: boolean;
  code:
    | "DETERMINISTIC_OK"
    | "COMPATIBLE_LEGACY_BRANCH"
    | "COMPATIBLE_PATCHED_BRANCH"
    | "NON_DETERMINISM_ERROR"
    | "HISTORY_TRUNCATION_ERROR"
    | "UNSUPPORTED_VERSION_ERROR";
  mismatchIndex: number;
  expectedStep: string | null;
  actualStep: string | null;
  violatingChangeId: string | null;
  resolvedVersion: number | null;
  action: string;
}

export interface IdempotencyFenceOperation {
  tenantId: string;
  idempotencyKey: string;
  payloadJson: string;
  nowUnixSeconds: number;
  ttlSeconds: number;
}

export interface IdempotencyFenceDecision {
  tenantId: string;
  idempotencyKey: string;
  payloadSha256: string;
  httpStatus: 200 | 201 | 422;
  outcome:
    | "CREATED_AND_COMMITTED"
    | "CREATED_AFTER_TTL_EXPIRY"
    | "IDEMPOTENT_REPLAY_HIT"
    | "IDEMPOTENCY_PAYLOAD_MISMATCH";
  sideEffectExecuted: boolean;
  cumulativeSideEffects: number;
}

export function computeReplayStateProjection(input: {
  workflowId: string;
  finalStatus: string;
  completedSteps: string[];
  compensatedSteps: string[];
  balanceCents: number;
  reservedCents: number;
  sideEffectCount: number;
  headEventHash: string;
}): ReplayStateProjection {
  const canonical = [
    input.workflowId,
    input.finalStatus,
    input.completedSteps.join(","),
    input.compensatedSteps.join(","),
    String(input.balanceCents),
    String(input.reservedCents),
    String(input.sideEffectCount),
    input.headEventHash,
  ].join("|");

  return {
    ...input,
    completedSteps: [...input.completedSteps],
    compensatedSteps: [...input.compensatedSteps],
    replayStateHash: sha256Hex(canonical),
  };
}

export function mixUint32(seed: number, attempt: number): number {
  let h = ((seed >>> 0) ^ Math.imul(attempt >>> 0, 0x9e3779b9)) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h >>> 0;
}

export function computeDecorrelatedJitterSchedule(
  baseMs: number,
  capMs: number,
  maxAttempts: number,
  seed: number,
): DecorrelatedJitterScheduleResult {
  if (baseMs <= 0) throw new Error("baseMs must be > 0");
  if (capMs < baseMs) throw new Error("capMs must be >= baseMs");
  if (maxAttempts <= 0 || maxAttempts > 64) throw new Error("maxAttempts must be in [1..64]");

  const steps: RetryBackoffStep[] = [];
  let prevSleep = baseMs;
  let cumulativeMs = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const upperBoundMs = Math.min(capMs, prevSleep * 3);
    const span = Math.max(1, upperBoundMs - baseMs + 1);
    const rnd = mixUint32(seed, attempt);
    const delayMs = baseMs + (rnd % span);
    cumulativeMs += delayMs;
    prevSleep = delayMs;
    steps.push({ attempt, upperBoundMs, delayMs, cumulativeMs });
  }

  return {
    baseMs,
    capMs,
    maxAttempts,
    seed: seed >>> 0,
    totalCumulativeMs: cumulativeMs,
    steps,
  };
}

export function evaluateWorkflowDeterminism(req: DeterminismCheckRequest): DeterminismCheckResult {
  let hasLegacyPatch = false;
  let hasActivePatch = false;
  let lastResolvedVersion: number | null = null;

  for (const decl of req.patchDeclarations) {
    if (Object.prototype.hasOwnProperty.call(req.recordedPatches, decl.changeId)) {
      const recordedVersion = req.recordedPatches[decl.changeId];
      if (recordedVersion < decl.minSupported || recordedVersion > decl.maxSupported) {
        return {
          compatible: false,
          code: "UNSUPPORTED_VERSION_ERROR",
          mismatchIndex: -1,
          expectedStep: null,
          actualStep: null,
          violatingChangeId: decl.changeId,
          resolvedVersion: recordedVersion,
          action: "FAIL_WORKFLOW_TASK_UNSUPPORTED_PATCH",
        };
      }
      hasActivePatch = true;
      lastResolvedVersion = recordedVersion;
    } else if (req.recordedSteps.length > 0) {
      if (DEFAULT_PATCH_VERSION < decl.minSupported) {
        return {
          compatible: false,
          code: "UNSUPPORTED_VERSION_ERROR",
          mismatchIndex: -1,
          expectedStep: null,
          actualStep: null,
          violatingChangeId: decl.changeId,
          resolvedVersion: DEFAULT_PATCH_VERSION,
          action: "FAIL_WORKFLOW_TASK_LEGACY_RETIRED",
        };
      }
      hasLegacyPatch = true;
      lastResolvedVersion = DEFAULT_PATCH_VERSION;
    } else {
      hasActivePatch = true;
      lastResolvedVersion = decl.maxSupported;
    }
  }

  const sharedLen = Math.min(req.recordedSteps.length, req.candidateSteps.length);
  for (let i = 0; i < sharedLen; i++) {
    if (req.recordedSteps[i] !== req.candidateSteps[i]) {
      return {
        compatible: false,
        code: "NON_DETERMINISM_ERROR",
        mismatchIndex: i,
        expectedStep: req.recordedSteps[i],
        actualStep: req.candidateSteps[i],
        violatingChangeId: null,
        resolvedVersion: lastResolvedVersion,
        action: "FAIL_WORKFLOW_TASK_AND_ALERT",
      };
    }
  }

  if (req.candidateSteps.length < req.recordedSteps.length) {
    return {
      compatible: false,
      code: "HISTORY_TRUNCATION_ERROR",
      mismatchIndex: req.candidateSteps.length,
      expectedStep: req.recordedSteps[req.candidateSteps.length],
      actualStep: "<EOF>",
      violatingChangeId: null,
      resolvedVersion: lastResolvedVersion,
      action: "FAIL_WORKFLOW_TASK_AND_ALERT",
    };
  }

  const code = hasLegacyPatch
    ? "COMPATIBLE_LEGACY_BRANCH"
    : hasActivePatch
      ? "COMPATIBLE_PATCHED_BRANCH"
      : "DETERMINISTIC_OK";

  return {
    compatible: true,
    code,
    mismatchIndex: -1,
    expectedStep: null,
    actualStep: null,
    violatingChangeId: null,
    resolvedVersion: lastResolvedVersion,
    action: "CONTINUE_DETERMINISTIC_REPLAY",
  };
}

export function evaluateIdempotencyFenceSequence(
  operations: readonly IdempotencyFenceOperation[],
): IdempotencyFenceDecision[] {
  const seen = new Map<string, { payloadSha256: string; expiresAtUnix: number }>();
  const decisions: IdempotencyFenceDecision[] = [];
  let cumulativeSideEffects = 0;

  for (const op of operations) {
    const compositeKey = `${op.tenantId}:${op.idempotencyKey}`;
    const payloadSha256 = sha256Hex(op.payloadJson);
    const existing = seen.get(compositeKey);

    if (!existing || op.nowUnixSeconds >= existing.expiresAtUnix) {
      const wasExpired = Boolean(existing);
      seen.set(compositeKey, {
        payloadSha256,
        expiresAtUnix: op.nowUnixSeconds + op.ttlSeconds,
      });
      cumulativeSideEffects++;
      decisions.push({
        tenantId: op.tenantId,
        idempotencyKey: op.idempotencyKey,
        payloadSha256,
        httpStatus: 201,
        outcome: wasExpired ? "CREATED_AFTER_TTL_EXPIRY" : "CREATED_AND_COMMITTED",
        sideEffectExecuted: true,
        cumulativeSideEffects,
      });
    } else if (existing.payloadSha256 === payloadSha256) {
      decisions.push({
        tenantId: op.tenantId,
        idempotencyKey: op.idempotencyKey,
        payloadSha256,
        httpStatus: 200,
        outcome: "IDEMPOTENT_REPLAY_HIT",
        sideEffectExecuted: false,
        cumulativeSideEffects,
      });
    } else {
      decisions.push({
        tenantId: op.tenantId,
        idempotencyKey: op.idempotencyKey,
        payloadSha256,
        httpStatus: 422,
        outcome: "IDEMPOTENCY_PAYLOAD_MISMATCH",
        sideEffectExecuted: false,
        cumulativeSideEffects,
      });
    }
  }

  return decisions;
}
