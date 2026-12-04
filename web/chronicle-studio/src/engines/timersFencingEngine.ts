import {
  sha256Hex,
  verifyHashChain,
  type LedgerAccount,
  type OutboxRecord,
  type WorkflowEventRecord,
} from "./chronicleEngine";

export type MisfirePolicy = "SKIP" | "FIRE_ONCE" | "CATCH_UP";

export type TimerOutcome =
  | "Scheduled"
  | "Sleeping"
  | "Fired"
  | "SkippedMisfire"
  | "ReplayedFromCheckpoint";

export interface ParsedCronSchedule {
  expression: string;
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
}

export interface TimerWheelOccurrence {
  occurrenceIndex: number;
  scheduledUnixSeconds: number;
  wheelSlot: number;
  wheelRound: number;
  outcome: TimerOutcome;
  idempotencyKey: string;
}

export interface TimerCheckpointRecord {
  workflowId: string;
  timerId: string;
  cronExpression: string | null;
  scheduledAtUnixSeconds: number;
  fireAtUnixSeconds: number;
  wheelSlot: number;
  wheelRound: number;
  fired: boolean;
  firedAtUnixSeconds: number | null;
}

export interface TimerScheduleReplayOptions {
  workflowId: string;
  timerId: string;
  cronExpression?: string | null;
  misfirePolicy: MisfirePolicy;
  scheduledAtUnixSeconds: number;
  sleepDurationSeconds: number;
  outageDurationSeconds: number;
  currentTimeUnixSeconds?: number | null;
  simulateSigkillDuringSleep?: boolean;
  wheelSlots?: number;
  maxCatchUpFires?: number;
}

export interface TimerScheduleReplayResult {
  workflowId: string;
  timerId: string;
  cronExpression: string | null;
  misfirePolicy: MisfirePolicy;
  wheelSlots: number;
  evaluatedAtUnixSeconds: number;
  checkpointPreservedAcrossSigkill: boolean;
  dueOccurrencesCount: number;
  firedCount: number;
  skippedCount: number;
  replayedFromCheckpointCount: number;
  duplicateFiresPrevented: number;
  remainingSleepSeconds: number;
  nextFireUnixSeconds: number;
  occurrences: TimerWheelOccurrence[];
}

export type FencingAction = "ACQUIRE_LEASE" | "COMMIT_LEDGER" | "SIMULATE_SPLIT_BRAIN";

export interface RegionReplicationStatus {
  region: string;
  replicatedEpoch: number;
  lagMs: number;
  inQuorum: boolean;
  role: "PRIMARY_LEADER" | "ACTIVE_REPLICA";
}

export interface FencingLeaseTimelineEntry {
  timestampUnixMs: number;
  workerId: string;
  region: string;
  epochToken: number;
  eventKind: string;
  outcome: string;
  detail: string;
}

export interface FencingGuardRequest {
  partitionKey: string;
  workerId: string;
  region?: string;
  action: FencingAction;
  fencingToken?: number | null;
  idempotencyKey?: string | null;
  amountCents?: number;
  leaseTtlMs?: number;
  nowUnixMs?: number | null;
  zombieWorkerId?: string | null;
  zombieRegion?: string | null;
}

export interface FencingGuardResult {
  partitionKey: string;
  action: FencingAction;
  accepted: boolean;
  httpStatus: 200 | 409;
  errorCode: string | null;
  message: string;
  submittedToken: number;
  currentEpoch: number;
  highestCommittedToken: number;
  activeLeaderWorkerId: string | null;
  activeLeaderRegion: string | null;
  quorumSatisfied: boolean;
  zombieCommitsRejected: number;
  committedDeltaCents: number;
  regionReplicationStates: RegionReplicationStatus[];
  leaseTimeline: FencingLeaseTimelineEntry[];
}

export interface SignedAuditDossier {
  schemaVersion: "chronicle-audit-v3.0";
  exportedAtIso: string;
  runtime: "Chronicle v3.0 (.NET 10 Native-AOT Kernel + PGlite PG17 WASM)";
  pgEngineMode: string;
  hashChainAudit: {
    valid: boolean;
    brokenAtSeqId: number | null;
    totalEvents: number;
    headSha256: string | null;
  };
  accounts: LedgerAccount[];
  outboxSummary: {
    total: number;
    pending: number;
    dispatched: number;
    deadLettered: number;
  };
  timerReplay: TimerScheduleReplayResult | null;
  fencingGuard: FencingGuardResult | null;
  events: WorkflowEventRecord[];
  outbox: OutboxRecord[];
  dossierSha256: string;
}

export const ACTIVE_REGIONS = ["ap-southeast-1", "us-east-1", "eu-central-1"] as const;
export const DEFAULT_GRACE_WINDOW_SECONDS = 5;
export const STALE_FENCING_TOKEN_CODE = "STALE_FENCING_TOKEN";
export const LEASE_HELD_CODE = "LEASE_HELD_BY_ACTIVE_LEADER";
export const LEASE_EXPIRED_CODE = "LEASE_EXPIRED";
export const FUTURE_TOKEN_CODE = "FUTURE_FENCING_TOKEN_INVALID";

function parseCronField(
  token: string,
  min: number,
  max: number,
  fieldName: string,
  allowSevenAsSunday = false
): Set<number> {
  const values = new Set<number>();
  const parts = token.split(",").filter((p) => p.length > 0);
  if (parts.length === 0) {
    throw new Error(`Empty cron field '${fieldName}'`);
  }

  for (const rawPart of parts) {
    const stepSplit = rawPart.split("/");
    if (stepSplit.length > 2) {
      throw new Error(`Invalid step syntax '${rawPart}' in '${fieldName}'`);
    }

    let step = 1;
    if (stepSplit.length === 2) {
      if (!/^\d+$/.test(stepSplit[1])) {
        throw new Error(`Invalid step value '${stepSplit[1]}' in '${fieldName}'`);
      }
      step = Number.parseInt(stepSplit[1], 10);
      if (step <= 0) {
        throw new Error(`Step must be > 0 in '${fieldName}'`);
      }
    }

    const rangePart = stepSplit[0];
    let rangeStart: number;
    let rangeEnd: number;

    if (rangePart === "*") {
      rangeStart = min;
      rangeEnd = max;
    } else if (rangePart.includes("-")) {
      const bounds = rangePart.split("-");
      if (bounds.length !== 2 || !/^\d+$/.test(bounds[0]) || !/^\d+$/.test(bounds[1])) {
        throw new Error(`Invalid range '${rangePart}' in '${fieldName}'`);
      }
      rangeStart = Number.parseInt(bounds[0], 10);
      rangeEnd = Number.parseInt(bounds[1], 10);
      if (allowSevenAsSunday && rangeEnd === 7) rangeEnd = 6;
      if (rangeStart < min || rangeEnd > max || rangeStart > rangeEnd) {
        throw new Error(`Range '${rangePart}' out of bounds [${min}..${max}] in '${fieldName}'`);
      }
    } else {
      if (!/^\d+$/.test(rangePart)) {
        throw new Error(`Invalid value '${rangePart}' in '${fieldName}'`);
      }
      let single = Number.parseInt(rangePart, 10);
      if (allowSevenAsSunday && single === 7) single = 0;
      if (single < min || single > max) {
        throw new Error(`Value ${single} out of bounds [${min}..${max}] in '${fieldName}'`);
      }
      rangeStart = single;
      rangeEnd = stepSplit.length === 2 ? max : single;
    }

    for (let v = rangeStart; v <= rangeEnd; v += step) {
      values.add(v);
    }
  }

  if (values.size === 0) {
    throw new Error(`Cron field '${fieldName}' produced no valid values`);
  }
  return values;
}

export function parseCronExpression(expr: string): ParsedCronSchedule {
  const trimmed = expr.trim();
  if (!trimmed) {
    throw new Error("Cron expression must be non-empty");
  }
  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5) {
    throw new Error(`Cron expression '${expr}' must have exactly 5 fields (min hour dom month dow)`);
  }
  return {
    expression: fields.join(" "),
    minutes: parseCronField(fields[0], 0, 59, "minute"),
    hours: parseCronField(fields[1], 0, 23, "hour"),
    daysOfMonth: parseCronField(fields[2], 1, 31, "day-of-month"),
    months: parseCronField(fields[3], 1, 12, "month"),
    daysOfWeek: parseCronField(fields[4], 0, 6, "day-of-week", true),
  };
}

export function matchesCronUtc(schedule: ParsedCronSchedule, unixSeconds: number): boolean {
  const d = new Date(unixSeconds * 1000);
  return (
    schedule.minutes.has(d.getUTCMinutes()) &&
    schedule.hours.has(d.getUTCHours()) &&
    schedule.daysOfMonth.has(d.getUTCDate()) &&
    schedule.months.has(d.getUTCMonth() + 1) &&
    schedule.daysOfWeek.has(d.getUTCDay())
  );
}

export function computeWheelPosition(
  fireAtUnixSeconds: number,
  baseUnixSeconds: number,
  wheelSlots = 64,
  tickSeconds = 60
): { wheelSlot: number; wheelRound: number } {
  if (wheelSlots < 4 || wheelSlots > 512) {
    throw new Error("wheelSlots must be between 4 and 512");
  }
  if (tickSeconds <= 0) {
    throw new Error("tickSeconds must be positive");
  }
  const deltaTicks = Math.max(0, Math.floor((fireAtUnixSeconds - baseUnixSeconds) / tickSeconds));
  return {
    wheelSlot: deltaTicks % wheelSlots,
    wheelRound: Math.floor(deltaTicks / wheelSlots),
  };
}

export function enumerateCronOccurrences(
  schedule: ParsedCronSchedule,
  fromExclusiveUnixSeconds: number,
  toInclusiveUnixSeconds: number,
  maxOccurrences = 256
): number[] {
  if (toInclusiveUnixSeconds <= fromExclusiveUnixSeconds) return [];
  const results: number[] = [];
  const startMinuteUnix = (Math.floor(fromExclusiveUnixSeconds / 60) + 1) * 60;
  const cap = Math.max(1, Math.min(2048, maxOccurrences));
  for (let ts = startMinuteUnix; ts <= toInclusiveUnixSeconds && results.length < cap; ts += 60) {
    if (matchesCronUtc(schedule, ts)) {
      results.push(ts);
    }
  }
  return results;
}

export function findNextCronOccurrence(schedule: ParsedCronSchedule, afterUnixSeconds: number): number {
  const startMinuteUnix = (Math.floor(afterUnixSeconds / 60) + 1) * 60;
  const maxMinutes = 366 * 24 * 60;
  for (let i = 0; i < maxMinutes; i++) {
    const ts = startMinuteUnix + i * 60;
    if (matchesCronUtc(schedule, ts)) return ts;
  }
  throw new Error(`No cron occurrence found within 366 days for '${schedule.expression}'`);
}

export class DurableTimerRuntime {
  private checkpoints = new Map<string, TimerCheckpointRecord>();
  private firedKeys = new Set<string>();

  reset(): void {
    this.checkpoints.clear();
    this.firedKeys.clear();
  }

  getCheckpoints(): TimerCheckpointRecord[] {
    return Array.from(this.checkpoints.values()).map((c) => ({ ...c }));
  }

  scheduleAndReplay(opts: TimerScheduleReplayOptions): TimerScheduleReplayResult {
    if (!opts.workflowId.trim() || !opts.timerId.trim()) {
      throw new Error("workflowId and timerId must be non-empty");
    }
    const wheelSlots = opts.wheelSlots ?? 64;
    if (wheelSlots < 4 || wheelSlots > 512) {
      throw new Error("wheelSlots must be between 4 and 512");
    }
    if (opts.sleepDurationSeconds < 0 || opts.outageDurationSeconds < 0) {
      throw new Error("sleepDurationSeconds and outageDurationSeconds must be >= 0");
    }

    const cron = opts.cronExpression && opts.cronExpression.trim() ? parseCronExpression(opts.cronExpression) : null;
    const evaluatedAt =
      opts.currentTimeUnixSeconds ??
      opts.scheduledAtUnixSeconds + opts.sleepDurationSeconds + opts.outageDurationSeconds;

    if (evaluatedAt < opts.scheduledAtUnixSeconds) {
      throw new Error("currentTimeUnixSeconds cannot precede scheduledAtUnixSeconds");
    }

    const checkpointKey = `${opts.workflowId}:${opts.timerId}`;
    const existed = this.checkpoints.has(checkpointKey);
    if (!existed) {
      const fireAt = opts.scheduledAtUnixSeconds + opts.sleepDurationSeconds;
      const { wheelSlot, wheelRound } = computeWheelPosition(fireAt, opts.scheduledAtUnixSeconds, wheelSlots);
      this.checkpoints.set(checkpointKey, {
        workflowId: opts.workflowId,
        timerId: opts.timerId,
        cronExpression: cron ? cron.expression : null,
        scheduledAtUnixSeconds: opts.scheduledAtUnixSeconds,
        fireAtUnixSeconds: fireAt,
        wheelSlot,
        wheelRound,
        fired: false,
        firedAtUnixSeconds: null,
      });
    }

    const checkpoint = this.checkpoints.get(checkpointKey)!;
    const checkpointPreservedAcrossSigkill = Boolean(opts.simulateSigkillDuringSleep || existed);
    const occurrences: TimerWheelOccurrence[] = [];
    let firedCount = 0;
    let skippedCount = 0;
    let replayedFromCheckpointCount = 0;
    let duplicateFiresPrevented = 0;

    if (!cron) {
      const occKey = `${opts.workflowId}:timer:fire:${opts.timerId}:0`;
      const remaining = Math.max(0, checkpoint.fireAtUnixSeconds - evaluatedAt);
      if (evaluatedAt < checkpoint.fireAtUnixSeconds) {
        occurrences.push({
          occurrenceIndex: 0,
          scheduledUnixSeconds: checkpoint.fireAtUnixSeconds,
          wheelSlot: checkpoint.wheelSlot,
          wheelRound: checkpoint.wheelRound,
          outcome: "Sleeping",
          idempotencyKey: occKey,
        });
      } else if (this.firedKeys.has(occKey)) {
        replayedFromCheckpointCount++;
        duplicateFiresPrevented++;
        occurrences.push({
          occurrenceIndex: 0,
          scheduledUnixSeconds: checkpoint.fireAtUnixSeconds,
          wheelSlot: checkpoint.wheelSlot,
          wheelRound: checkpoint.wheelRound,
          outcome: "ReplayedFromCheckpoint",
          idempotencyKey: occKey,
        });
      } else {
        this.firedKeys.add(occKey);
        firedCount++;
        checkpoint.fired = true;
        checkpoint.firedAtUnixSeconds = evaluatedAt;
        occurrences.push({
          occurrenceIndex: 0,
          scheduledUnixSeconds: checkpoint.fireAtUnixSeconds,
          wheelSlot: checkpoint.wheelSlot,
          wheelRound: checkpoint.wheelRound,
          outcome: "Fired",
          idempotencyKey: occKey,
        });
      }

      return {
        workflowId: opts.workflowId,
        timerId: opts.timerId,
        cronExpression: null,
        misfirePolicy: opts.misfirePolicy,
        wheelSlots,
        evaluatedAtUnixSeconds: evaluatedAt,
        checkpointPreservedAcrossSigkill,
        dueOccurrencesCount: evaluatedAt >= checkpoint.fireAtUnixSeconds ? 1 : 0,
        firedCount,
        skippedCount,
        replayedFromCheckpointCount,
        duplicateFiresPrevented,
        remainingSleepSeconds: remaining,
        nextFireUnixSeconds: remaining > 0 ? checkpoint.fireAtUnixSeconds : 0,
        occurrences,
      };
    }

    const maxCatchUp = Math.max(1, Math.min(1024, opts.maxCatchUpFires ?? 256));
    const dueTicks = enumerateCronOccurrences(cron, checkpoint.scheduledAtUnixSeconds, evaluatedAt, maxCatchUp);

    dueTicks.forEach((tickUnix, idx) => {
      const { wheelSlot, wheelRound } = computeWheelPosition(tickUnix, checkpoint.scheduledAtUnixSeconds, wheelSlots);
      const occKey = `${opts.workflowId}:timer:cron:${opts.timerId}:${tickUnix}`;
      const isLast = idx === dueTicks.length - 1;
      const inGrace = evaluatedAt - tickUnix <= DEFAULT_GRACE_WINDOW_SECONDS;

      const shouldFire =
        opts.misfirePolicy === "SKIP"
          ? inGrace
          : opts.misfirePolicy === "FIRE_ONCE"
            ? isLast
            : true;

      if (!shouldFire) {
        skippedCount++;
        occurrences.push({
          occurrenceIndex: idx,
          scheduledUnixSeconds: tickUnix,
          wheelSlot,
          wheelRound,
          outcome: "SkippedMisfire",
          idempotencyKey: occKey,
        });
        return;
      }

      if (this.firedKeys.has(occKey)) {
        replayedFromCheckpointCount++;
        duplicateFiresPrevented++;
        occurrences.push({
          occurrenceIndex: idx,
          scheduledUnixSeconds: tickUnix,
          wheelSlot,
          wheelRound,
          outcome: "ReplayedFromCheckpoint",
          idempotencyKey: occKey,
        });
      } else {
        this.firedKeys.add(occKey);
        firedCount++;
        occurrences.push({
          occurrenceIndex: idx,
          scheduledUnixSeconds: tickUnix,
          wheelSlot,
          wheelRound,
          outcome: "Fired",
          idempotencyKey: occKey,
        });
      }
    });

    if (firedCount > 0) {
      checkpoint.fired = true;
      checkpoint.firedAtUnixSeconds = evaluatedAt;
    }

    const nextFire = findNextCronOccurrence(cron, evaluatedAt);
    return {
      workflowId: opts.workflowId,
      timerId: opts.timerId,
      cronExpression: cron.expression,
      misfirePolicy: opts.misfirePolicy,
      wheelSlots,
      evaluatedAtUnixSeconds: evaluatedAt,
      checkpointPreservedAcrossSigkill,
      dueOccurrencesCount: dueTicks.length,
      firedCount,
      skippedCount,
      replayedFromCheckpointCount,
      duplicateFiresPrevented,
      remainingSleepSeconds: dueTicks.length === 0 ? Math.max(0, nextFire - evaluatedAt) : 0,
      nextFireUnixSeconds: nextFire,
      occurrences,
    };
  }
}

interface PartitionStateInternal {
  partitionKey: string;
  currentEpoch: number;
  highestCommittedToken: number;
  leaderWorkerId: string | null;
  leaderRegion: string | null;
  leaseGrantedAtUnixMs: number;
  leaseExpiresAtUnixMs: number;
  totalCommitsAccepted: number;
  zombieCommitsRejected: number;
  committedDeltaCents: number;
  regionEpochs: Map<string, number>;
  committedKeys: Set<string>;
  timeline: FencingLeaseTimelineEntry[];
}

export class FencingTokenRuntime {
  private partitions = new Map<string, PartitionStateInternal>();

  reset(): void {
    this.partitions.clear();
  }

  getAllTimelineEntries(): FencingLeaseTimelineEntry[] {
    const out: FencingLeaseTimelineEntry[] = [];
    for (const p of this.partitions.values()) {
      out.push(...p.timeline);
    }
    return out;
  }

  execute(req: FencingGuardRequest): FencingGuardResult {
    if (!req.partitionKey.trim() || !req.workerId.trim()) {
      throw new Error("partitionKey and workerId must be non-empty");
    }
    const amountCents = req.amountCents ?? 450_000;
    const leaseTtlMs = req.leaseTtlMs ?? 10_000;
    if (amountCents < 0) throw new Error("amountCents cannot be negative");
    if (leaseTtlMs <= 0) throw new Error("leaseTtlMs must be positive");

    const nowMs = req.nowUnixMs ?? Date.now();
    const region = req.region?.trim() || ACTIVE_REGIONS[0];
    const p = this.getOrCreatePartition(req.partitionKey);

    if (req.action === "ACQUIRE_LEASE") {
      return this.handleAcquire(p, req.workerId, region, leaseTtlMs, nowMs);
    }
    if (req.action === "COMMIT_LEDGER") {
      return this.handleCommit(p, req, region, amountCents, nowMs);
    }
    return this.handleSimulateSplitBrain(p, req, region, amountCents, leaseTtlMs, nowMs);
  }

  private getOrCreatePartition(partitionKey: string): PartitionStateInternal {
    let p = this.partitions.get(partitionKey);
    if (!p) {
      const regionEpochs = new Map<string, number>();
      for (const r of ACTIVE_REGIONS) regionEpochs.set(r, 0);
      p = {
        partitionKey,
        currentEpoch: 0,
        highestCommittedToken: 0,
        leaderWorkerId: null,
        leaderRegion: null,
        leaseGrantedAtUnixMs: 0,
        leaseExpiresAtUnixMs: 0,
        totalCommitsAccepted: 0,
        zombieCommitsRejected: 0,
        committedDeltaCents: 0,
        regionEpochs,
        committedKeys: new Set<string>(),
        timeline: [],
      };
      this.partitions.set(partitionKey, p);
    }
    return p;
  }

  private replicateEpoch(p: PartitionStateInternal, leaderRegion: string, epoch: number): void {
    for (const r of ACTIVE_REGIONS) {
      p.regionEpochs.set(r, epoch);
    }
    p.regionEpochs.set(leaderRegion, epoch);
  }

  private handleAcquire(
    p: PartitionStateInternal,
    workerId: string,
    region: string,
    leaseTtlMs: number,
    nowMs: number
  ): FencingGuardResult {
    const active = p.leaderWorkerId !== null && nowMs < p.leaseExpiresAtUnixMs;
    if (active && p.leaderWorkerId !== workerId) {
      p.timeline.push({
        timestampUnixMs: nowMs,
        workerId,
        region,
        epochToken: p.currentEpoch,
        eventKind: "LEASE_CONTESTED",
        outcome: "REJECTED_409",
        detail: `Active lease held by ${p.leaderWorkerId} (${p.leaderRegion})`,
      });
      return this.buildResult(
        p,
        "ACQUIRE_LEASE",
        false,
        409,
        LEASE_HELD_CODE,
        `Partition '${p.partitionKey}' lease currently held by '${p.leaderWorkerId}' at epoch #${p.currentEpoch}.`,
        p.currentEpoch
      );
    }

    if (active && p.leaderWorkerId === workerId) {
      p.leaseExpiresAtUnixMs = nowMs + leaseTtlMs;
      p.timeline.push({
        timestampUnixMs: nowMs,
        workerId,
        region,
        epochToken: p.currentEpoch,
        eventKind: "LEASE_RENEWED",
        outcome: "ACCEPTED_200",
        detail: `Lease extended by ${leaseTtlMs}ms under epoch #${p.currentEpoch}`,
      });
      return this.buildResult(
        p,
        "ACQUIRE_LEASE",
        true,
        200,
        null,
        `Leader '${workerId}' renewed lease at monotonic epoch #${p.currentEpoch}.`,
        p.currentEpoch
      );
    }

    const nextEpoch = p.currentEpoch + 1;
    p.currentEpoch = nextEpoch;
    p.leaderWorkerId = workerId;
    p.leaderRegion = region;
    p.leaseGrantedAtUnixMs = nowMs;
    p.leaseExpiresAtUnixMs = nowMs + leaseTtlMs;
    this.replicateEpoch(p, region, nextEpoch);
    p.timeline.push({
      timestampUnixMs: nowMs,
      workerId,
      region,
      epochToken: nextEpoch,
      eventKind: "LEASE_ACQUIRED",
      outcome: "ACCEPTED_200",
      detail: `Elected leader in ${region} with monotonic fencing token epoch #${nextEpoch}`,
    });

    return this.buildResult(
      p,
      "ACQUIRE_LEASE",
      true,
      200,
      null,
      `Lease granted to '${workerId}' (${region}) with monotonic epoch #${nextEpoch}.`,
      nextEpoch
    );
  }

  private handleCommit(
    p: PartitionStateInternal,
    req: FencingGuardRequest,
    region: string,
    amountCents: number,
    nowMs: number
  ): FencingGuardResult {
    const token = req.fencingToken;
    if (token === null || token === undefined || token <= 0) {
      throw new Error("fencingToken must be a positive integer for COMMIT_LEDGER");
    }

    if (token < p.currentEpoch || token < p.highestCommittedToken) {
      p.zombieCommitsRejected++;
      const detail = `Rejected stale zombie write from ${req.workerId} (${region}): token #${token} < active epoch #${p.currentEpoch}. Zero ledger mutation.`;
      p.timeline.push({
        timestampUnixMs: nowMs,
        workerId: req.workerId,
        region,
        epochToken: token,
        eventKind: "ZOMBIE_COMMIT_BLOCKED",
        outcome: "REJECTED_409_STALE_FENCING_TOKEN",
        detail,
      });
      return this.buildResult(p, "COMMIT_LEDGER", false, 409, STALE_FENCING_TOKEN_CODE, detail, token);
    }

    if (token > p.currentEpoch) {
      const detail = `Token #${token} exceeds coordinator epoch #${p.currentEpoch}.`;
      p.timeline.push({
        timestampUnixMs: nowMs,
        workerId: req.workerId,
        region,
        epochToken: token,
        eventKind: "INVALID_FUTURE_TOKEN",
        outcome: "REJECTED_409",
        detail,
      });
      return this.buildResult(p, "COMMIT_LEDGER", false, 409, FUTURE_TOKEN_CODE, detail, token);
    }

    if (nowMs >= p.leaseExpiresAtUnixMs) {
      const detail = `Lease for epoch #${token} expired before commit.`;
      p.timeline.push({
        timestampUnixMs: nowMs,
        workerId: req.workerId,
        region,
        epochToken: token,
        eventKind: "COMMIT_LEASE_EXPIRED",
        outcome: "REJECTED_409",
        detail,
      });
      return this.buildResult(p, "COMMIT_LEDGER", false, 409, LEASE_EXPIRED_CODE, detail, token);
    }

    const commitKey = req.idempotencyKey?.trim() || `${p.partitionKey}:commit:epoch:${token}:${p.totalCommitsAccepted + 1}`;
    if (p.committedKeys.has(commitKey)) {
      return this.buildResult(
        p,
        "COMMIT_LEDGER",
        true,
        200,
        null,
        `Idempotent retry '${commitKey}' at epoch #${token}: zero duplicate mutations.`,
        token
      );
    }

    p.committedKeys.add(commitKey);
    p.highestCommittedToken = Math.max(p.highestCommittedToken, token);
    p.totalCommitsAccepted++;
    p.committedDeltaCents += amountCents;
    this.replicateEpoch(p, region, token);

    p.timeline.push({
      timestampUnixMs: nowMs,
      workerId: req.workerId,
      region,
      epochToken: token,
      eventKind: "FENCED_COMMIT_ACCEPTED",
      outcome: "COMMITTED_200",
      detail: `Committed $${(amountCents / 100).toFixed(2)} under epoch #${token} across 3/3 active regions.`,
    });

    return this.buildResult(
      p,
      "COMMIT_LEDGER",
      true,
      200,
      null,
      `Committed $${(amountCents / 100).toFixed(2)} with valid fencing token epoch #${token}.`,
      token
    );
  }

  private handleSimulateSplitBrain(
    p: PartitionStateInternal,
    req: FencingGuardRequest,
    failoverRegion: string,
    amountCents: number,
    leaseTtlMs: number,
    nowMs: number
  ): FencingGuardResult {
    const zombieWorker = req.zombieWorkerId?.trim() || "worker-ap-southeast-1a";
    const zombieRegion = req.zombieRegion?.trim() || "ap-southeast-1";
    const t0 = Math.max(nowMs, p.leaseExpiresAtUnixMs + 100);

    const initial = this.handleAcquire(p, zombieWorker, zombieRegion, leaseTtlMs, t0);
    const staleEpoch = initial.currentEpoch;

    const tFailover = t0 + leaseTtlMs + 5_000;
    p.timeline.push({
      timestampUnixMs: t0 + leaseTtlMs,
      workerId: zombieWorker,
      region: zombieRegion,
      epochToken: staleEpoch,
      eventKind: "GC_PAUSE_LEASE_EXPIRED",
      outcome: "LEASE_LOST",
      detail: `${zombieWorker} stalled in 15s GC STW pause; lease expired while worker unaware.`,
    });

    const failover = this.handleAcquire(p, req.workerId, failoverRegion, leaseTtlMs, tFailover);
    const activeEpoch = failover.currentEpoch;

    this.handleCommit(
      p,
      {
        partitionKey: p.partitionKey,
        workerId: req.workerId,
        region: failoverRegion,
        action: "COMMIT_LEDGER",
        fencingToken: activeEpoch,
        idempotencyKey: `${p.partitionKey}:leader-commit:epoch:${activeEpoch}`,
        amountCents,
        leaseTtlMs,
        nowUnixMs: tFailover + 40,
      },
      failoverRegion,
      amountCents,
      tFailover + 40
    );

    const zombieRes = this.handleCommit(
      p,
      {
        partitionKey: p.partitionKey,
        workerId: zombieWorker,
        region: zombieRegion,
        action: "COMMIT_LEDGER",
        fencingToken: staleEpoch,
        idempotencyKey: `${p.partitionKey}:zombie-commit:epoch:${staleEpoch}`,
        amountCents,
        leaseTtlMs,
        nowUnixMs: tFailover + 120,
      },
      zombieRegion,
      amountCents,
      tFailover + 120
    );

    return { ...zombieRes, action: "SIMULATE_SPLIT_BRAIN" };
  }

  private buildResult(
    p: PartitionStateInternal,
    action: FencingAction,
    accepted: boolean,
    httpStatus: 200 | 409,
    errorCode: string | null,
    message: string,
    submittedToken: number
  ): FencingGuardResult {
    const regionReplicationStates: RegionReplicationStatus[] = ACTIVE_REGIONS.map((r) => {
      const repEpoch = p.regionEpochs.get(r) ?? 0;
      const isLeader = r === p.leaderRegion;
      const lagMs = isLeader ? 2 : r === "ap-southeast-1" ? 36 : r === "us-east-1" ? 54 : 44;
      return {
        region: r,
        replicatedEpoch: repEpoch,
        lagMs,
        inQuorum: repEpoch >= p.currentEpoch && p.currentEpoch > 0,
        role: isLeader ? "PRIMARY_LEADER" : "ACTIVE_REPLICA",
      };
    });
    const inQuorumCount = regionReplicationStates.filter((r) => r.inQuorum).length;
    return {
      partitionKey: p.partitionKey,
      action,
      accepted,
      httpStatus,
      errorCode,
      message,
      submittedToken,
      currentEpoch: p.currentEpoch,
      highestCommittedToken: p.highestCommittedToken,
      activeLeaderWorkerId: p.leaderWorkerId,
      activeLeaderRegion: p.leaderRegion,
      quorumSatisfied: inQuorumCount >= 2,
      zombieCommitsRejected: p.zombieCommitsRejected,
      committedDeltaCents: p.committedDeltaCents,
      regionReplicationStates,
      leaseTimeline: [...p.timeline],
    };
  }
}

export function buildSignedAuditDossier(params: {
  pgEngineMode: string;
  accounts: LedgerAccount[];
  events: WorkflowEventRecord[];
  outbox: OutboxRecord[];
  timerReplay: TimerScheduleReplayResult | null;
  fencingGuard: FencingGuardResult | null;
}): SignedAuditDossier {
  const audit = verifyHashChain(params.events);
  const headSha256 = params.events.length > 0 ? params.events[params.events.length - 1].sha256Hash : null;
  const baseBody = {
    schemaVersion: "chronicle-audit-v3.0" as const,
    exportedAtIso: new Date().toISOString(),
    runtime: "Chronicle v3.0 (.NET 10 Native-AOT Kernel + PGlite PG17 WASM)" as const,
    pgEngineMode: params.pgEngineMode,
    hashChainAudit: {
      valid: audit.valid,
      brokenAtSeqId: audit.brokenAtSeqId,
      totalEvents: params.events.length,
      headSha256,
    },
    accounts: params.accounts,
    outboxSummary: {
      total: params.outbox.length,
      pending: params.outbox.filter((m) => m.state === "PENDING").length,
      dispatched: params.outbox.filter((m) => m.state === "DISPATCHED").length,
      deadLettered: params.outbox.filter((m) => m.state === "DEAD_LETTERED").length,
    },
    timerReplay: params.timerReplay,
    fencingGuard: params.fencingGuard,
    events: params.events,
    outbox: params.outbox,
  };
  const dossierSha256 = sha256Hex(JSON.stringify(baseBody));
  return { ...baseBody, dossierSha256 };
}
