import { describe, expect, it } from "vitest";
import { ChronicleRuntime } from "../chronicleEngine";
import {
  ACTIVE_REGIONS,
  DurableTimerRuntime,
  FUTURE_TOKEN_CODE,
  FencingTokenRuntime,
  LEASE_EXPIRED_CODE,
  LEASE_HELD_CODE,
  STALE_FENCING_TOKEN_CODE,
  buildSignedAuditDossier,
  computeWheelPosition,
  enumerateCronOccurrences,
  findNextCronOccurrence,
  parseCronExpression,
} from "../timersFencingEngine";

const BASE_UNIX = 1764806400; // 2025-12-04T00:00:00Z
const T0_MS = 1_764_806_400_000;

describe("DurableTimerRuntime & Hashed Timing Wheel Engine", () => {
  it("parses step expressions, comma lists, ranges, and normalizes Sunday=7", () => {
    const s1 = parseCronExpression("*/5 * * * *");
    expect(s1.minutes.size).toBe(12);
    expect(s1.minutes.has(0)).toBe(true);
    expect(s1.minutes.has(55)).toBe(true);

    const s2 = parseCronExpression("0,15,30,45 9-17 * * 1-5");
    expect(Array.from(s2.minutes).sort((a, b) => a - b)).toEqual([0, 15, 30, 45]);
    expect(s2.hours.size).toBe(9);
    expect(s2.daysOfWeek.has(0)).toBe(false);

    const s3 = parseCronExpression("0 0 1 1 7");
    expect(s3.daysOfWeek.has(0)).toBe(true);
  });

  it.each(["", "*/5 * * *", "60 * * * *", "*/0 * * * *", "15-5 * * * *", "foo * * * *"])(
    "rejects malformed cron expression '%s'",
    (expr) => {
      expect(() => parseCronExpression(expr)).toThrow();
    }
  );

  it("maps fire timestamps deterministically onto 64-slot hashed timing wheel rounds", () => {
    expect(computeWheelPosition(BASE_UNIX, BASE_UNIX, 64)).toEqual({ wheelSlot: 0, wheelRound: 0 });
    expect(computeWheelPosition(BASE_UNIX + 300, BASE_UNIX, 64)).toEqual({ wheelSlot: 5, wheelRound: 0 });
    expect(computeWheelPosition(BASE_UNIX + 3840, BASE_UNIX, 64)).toEqual({ wheelSlot: 0, wheelRound: 1 });
    expect(computeWheelPosition(BASE_UNIX + 4140, BASE_UNIX, 64)).toEqual({ wheelSlot: 5, wheelRound: 1 });
    expect(computeWheelPosition(BASE_UNIX + 7740, BASE_UNIX, 64)).toEqual({ wheelSlot: 1, wheelRound: 2 });
  });

  it("enumerates cron occurrences and finds next future occurrence deterministically", () => {
    const sched = parseCronExpression("*/5 * * * *");
    const ticks = enumerateCronOccurrences(sched, BASE_UNIX, BASE_UNIX + 1200);
    expect(ticks).toEqual([BASE_UNIX + 300, BASE_UNIX + 600, BASE_UNIX + 900, BASE_UNIX + 1200]);
    expect(findNextCronOccurrence(sched, BASE_UNIX + 1200)).toBe(BASE_UNIX + 1500);
  });

  it("SKIP policy drops stale missed ticks outside the 5s grace window", () => {
    const rt = new DurableTimerRuntime();
    const res = rt.scheduleAndReplay({
      workflowId: "WF-SKIP",
      timerId: "TMR-1",
      cronExpression: "*/5 * * * *",
      misfirePolicy: "SKIP",
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 300,
      outageDurationSeconds: 1020,
      currentTimeUnixSeconds: BASE_UNIX + 1320,
      simulateSigkillDuringSleep: true,
    });

    expect(res.dueOccurrencesCount).toBe(4);
    expect(res.firedCount).toBe(0);
    expect(res.skippedCount).toBe(4);
    expect(res.checkpointPreservedAcrossSigkill).toBe(true);
    expect(res.nextFireUnixSeconds).toBe(BASE_UNIX + 1500);
  });

  it("SKIP policy executes latest tick when evaluated inside 5s grace window", () => {
    const rt = new DurableTimerRuntime();
    const res = rt.scheduleAndReplay({
      workflowId: "WF-SKIP-GRACE",
      timerId: "TMR-GRACE",
      cronExpression: "*/5 * * * *",
      misfirePolicy: "SKIP",
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 300,
      outageDurationSeconds: 902,
      currentTimeUnixSeconds: BASE_UNIX + 1202,
    });
    expect(res.dueOccurrencesCount).toBe(4);
    expect(res.firedCount).toBe(1);
    expect(res.skippedCount).toBe(3);
    expect(res.occurrences[3].outcome).toBe("Fired");
  });

  it("FIRE_ONCE policy coalesces 5 missed outage ticks into exactly 1 execution", () => {
    const rt = new DurableTimerRuntime();
    const res = rt.scheduleAndReplay({
      workflowId: "WF-ONCE",
      timerId: "TMR-ONCE",
      cronExpression: "*/5 * * * *",
      misfirePolicy: "FIRE_ONCE",
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 300,
      outageDurationSeconds: 1200,
      currentTimeUnixSeconds: BASE_UNIX + 1500,
    });
    expect(res.dueOccurrencesCount).toBe(5);
    expect(res.firedCount).toBe(1);
    expect(res.skippedCount).toBe(4);
    expect(res.occurrences[4].outcome).toBe("Fired");
  });

  it("CATCH_UP policy fires every missed occurrence chronologically and respects safety cap", () => {
    const rt = new DurableTimerRuntime();
    const res = rt.scheduleAndReplay({
      workflowId: "WF-CU",
      timerId: "TMR-CU",
      cronExpression: "*/5 * * * *",
      misfirePolicy: "CATCH_UP",
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 300,
      outageDurationSeconds: 900,
      currentTimeUnixSeconds: BASE_UNIX + 1200,
    });
    expect(res.firedCount).toBe(4);
    expect(res.skippedCount).toBe(0);

    const capped = rt.scheduleAndReplay({
      workflowId: "WF-CU-CAP",
      timerId: "TMR-CAP",
      cronExpression: "* * * * *",
      misfirePolicy: "CATCH_UP",
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 60,
      outageDurationSeconds: 7200,
      currentTimeUnixSeconds: BASE_UNIX + 7200,
      maxCatchUpFires: 12,
    });
    expect(capped.firedCount).toBe(12);
  });

  it("prevents duplicate fires when replaying the exact same cron window after reboot", () => {
    const rt = new DurableTimerRuntime();
    const opts = {
      workflowId: "WF-IDEM-CRON",
      timerId: "TMR-IDEM",
      cronExpression: "*/5 * * * *",
      misfirePolicy: "CATCH_UP" as const,
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 300,
      outageDurationSeconds: 900,
      currentTimeUnixSeconds: BASE_UNIX + 1200,
    };
    const first = rt.scheduleAndReplay(opts);
    const second = rt.scheduleAndReplay(opts);
    expect(first.firedCount).toBe(4);
    expect(second.firedCount).toBe(0);
    expect(second.replayedFromCheckpointCount).toBe(4);
    expect(second.duplicateFiresPrevented).toBe(4);
  });

  it("preserves exact remaining sleep deadline across worker SIGKILL and replays with 0 duplicates", () => {
    const rt = new DurableTimerRuntime();
    const mid = rt.scheduleAndReplay({
      workflowId: "WF-SLEEP",
      timerId: "ESCROW-HOLD",
      cronExpression: null,
      misfirePolicy: "FIRE_ONCE",
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 600,
      outageDurationSeconds: 0,
      currentTimeUnixSeconds: BASE_UNIX + 240,
      simulateSigkillDuringSleep: true,
    });
    expect(mid.checkpointPreservedAcrossSigkill).toBe(true);
    expect(mid.remainingSleepSeconds).toBe(360);
    expect(mid.firedCount).toBe(0);
    expect(mid.occurrences[0].outcome).toBe("Sleeping");

    const fired = rt.scheduleAndReplay({
      workflowId: "WF-SLEEP",
      timerId: "ESCROW-HOLD",
      cronExpression: null,
      misfirePolicy: "FIRE_ONCE",
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 600,
      outageDurationSeconds: 0,
      currentTimeUnixSeconds: BASE_UNIX + 600,
    });
    expect(fired.firedCount).toBe(1);

    const replay = rt.scheduleAndReplay({
      workflowId: "WF-SLEEP",
      timerId: "ESCROW-HOLD",
      cronExpression: null,
      misfirePolicy: "FIRE_ONCE",
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 600,
      outageDurationSeconds: 0,
      currentTimeUnixSeconds: BASE_UNIX + 660,
    });
    expect(replay.firedCount).toBe(0);
    expect(replay.duplicateFiresPrevented).toBe(1);
    expect(rt.getCheckpoints()).toHaveLength(1);
  });
});

describe("FencingTokenRuntime & Active-Active Split-Brain Guard", () => {
  it("grants Epoch #1 and achieves 3/3 active-active regional quorum", () => {
    const rt = new FencingTokenRuntime();
    const res = rt.execute({
      partitionKey: "SHARD-01",
      workerId: "worker-ap-1",
      region: "ap-southeast-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: T0_MS,
    });
    expect(res.accepted).toBe(true);
    expect(res.httpStatus).toBe(200);
    expect(res.currentEpoch).toBe(1);
    expect(res.quorumSatisfied).toBe(true);
    expect(res.regionReplicationStates).toHaveLength(ACTIVE_REGIONS.length);
  });

  it("allows same leader renewal without rotating epoch", () => {
    const rt = new FencingTokenRuntime();
    rt.execute({
      partitionKey: "SHARD-RN",
      workerId: "w1",
      region: "us-east-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: T0_MS,
    });
    const renew = rt.execute({
      partitionKey: "SHARD-RN",
      workerId: "w1",
      region: "us-east-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: T0_MS + 5_000,
    });
    expect(renew.accepted).toBe(true);
    expect(renew.currentEpoch).toBe(1);
  });

  it("rejects contested lease acquisition before expiry with 409 LEASE_HELD_BY_ACTIVE_LEADER", () => {
    const rt = new FencingTokenRuntime();
    rt.execute({
      partitionKey: "SHARD-LOCK",
      workerId: "w1",
      region: "ap-southeast-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: T0_MS,
    });
    const contested = rt.execute({
      partitionKey: "SHARD-LOCK",
      workerId: "w2",
      region: "us-east-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: T0_MS + 4_000,
    });
    expect(contested.accepted).toBe(false);
    expect(contested.httpStatus).toBe(409);
    expect(contested.errorCode).toBe(LEASE_HELD_CODE);
  });

  it("strictly increments epoch tokens across multi-region failovers", () => {
    const rt = new FencingTokenRuntime();
    const e1 = rt.execute({
      partitionKey: "SHARD-FO",
      workerId: "w-ap",
      region: "ap-southeast-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 5_000,
      nowUnixMs: T0_MS,
    });
    const e2 = rt.execute({
      partitionKey: "SHARD-FO",
      workerId: "w-us",
      region: "us-east-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 5_000,
      nowUnixMs: T0_MS + 6_000,
    });
    const e3 = rt.execute({
      partitionKey: "SHARD-FO",
      workerId: "w-eu",
      region: "eu-central-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 5_000,
      nowUnixMs: T0_MS + 12_000,
    });
    expect([e1.currentEpoch, e2.currentEpoch, e3.currentEpoch]).toEqual([1, 2, 3]);
  });

  it("hard-rejects stale zombie commit with 409 STALE_FENCING_TOKEN and zero duplicate ledger mutation", () => {
    const rt = new FencingTokenRuntime();
    rt.execute({
      partitionKey: "SHARD-Z",
      workerId: "worker-ap-1",
      region: "ap-southeast-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: T0_MS,
    });
    rt.execute({
      partitionKey: "SHARD-Z",
      workerId: "worker-us-2",
      region: "us-east-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: T0_MS + 15_000,
    });
    const ok = rt.execute({
      partitionKey: "SHARD-Z",
      workerId: "worker-us-2",
      region: "us-east-1",
      action: "COMMIT_LEDGER",
      fencingToken: 2,
      amountCents: 450_000,
      nowUnixMs: T0_MS + 15_050,
    });
    expect(ok.accepted).toBe(true);
    expect(ok.committedDeltaCents).toBe(450_000);

    const zombie = rt.execute({
      partitionKey: "SHARD-Z",
      workerId: "worker-ap-1",
      region: "ap-southeast-1",
      action: "COMMIT_LEDGER",
      fencingToken: 1,
      amountCents: 450_000,
      nowUnixMs: T0_MS + 15_120,
    });
    expect(zombie.accepted).toBe(false);
    expect(zombie.httpStatus).toBe(409);
    expect(zombie.errorCode).toBe(STALE_FENCING_TOKEN_CODE);
    expect(zombie.zombieCommitsRejected).toBe(1);
    expect(zombie.committedDeltaCents).toBe(450_000);
  });

  it("rejects fabricated future token and expired lease commits with 409", () => {
    const rt = new FencingTokenRuntime();
    rt.execute({
      partitionKey: "SHARD-EDGE",
      workerId: "w1",
      region: "us-east-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 5_000,
      nowUnixMs: T0_MS,
    });

    const future = rt.execute({
      partitionKey: "SHARD-EDGE",
      workerId: "w1",
      region: "us-east-1",
      action: "COMMIT_LEDGER",
      fencingToken: 99,
      amountCents: 10_000,
      nowUnixMs: T0_MS + 100,
    });
    expect(future.httpStatus).toBe(409);
    expect(future.errorCode).toBe(FUTURE_TOKEN_CODE);

    const expired = rt.execute({
      partitionKey: "SHARD-EDGE",
      workerId: "w1",
      region: "us-east-1",
      action: "COMMIT_LEDGER",
      fencingToken: 1,
      amountCents: 10_000,
      nowUnixMs: T0_MS + 6_000,
    });
    expect(expired.httpStatus).toBe(409);
    expect(expired.errorCode).toBe(LEASE_EXPIRED_CODE);
  });

  it("prevents double application on idempotent leader commit retries", () => {
    const rt = new FencingTokenRuntime();
    rt.execute({
      partitionKey: "SHARD-IDEM",
      workerId: "w1",
      region: "us-east-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: T0_MS,
    });
    const first = rt.execute({
      partitionKey: "SHARD-IDEM",
      workerId: "w1",
      region: "us-east-1",
      action: "COMMIT_LEDGER",
      fencingToken: 1,
      idempotencyKey: "tx-777",
      amountCents: 200_000,
      nowUnixMs: T0_MS + 100,
    });
    const retry = rt.execute({
      partitionKey: "SHARD-IDEM",
      workerId: "w1",
      region: "us-east-1",
      action: "COMMIT_LEDGER",
      fencingToken: 1,
      idempotencyKey: "tx-777",
      amountCents: 200_000,
      nowUnixMs: T0_MS + 200,
    });
    expect(first.accepted).toBe(true);
    expect(retry.accepted).toBe(true);
    expect(retry.committedDeltaCents).toBe(200_000);
  });

  it("executes atomic SIMULATE_SPLIT_BRAIN proof returning 409 STALE_FENCING_TOKEN", () => {
    const rt = new FencingTokenRuntime();
    const res = rt.execute({
      partitionKey: "LEDGER-SHARD-APAC-01",
      workerId: "worker-us-east-1b",
      region: "us-east-1",
      action: "SIMULATE_SPLIT_BRAIN",
      amountCents: 450_000,
      leaseTtlMs: 10_000,
      nowUnixMs: T0_MS,
    });
    expect(res.accepted).toBe(false);
    expect(res.httpStatus).toBe(409);
    expect(res.errorCode).toBe(STALE_FENCING_TOKEN_CODE);
    expect(res.currentEpoch).toBe(2);
    expect(res.submittedToken).toBe(1);
    expect(res.committedDeltaCents).toBe(450_000);
    expect(res.quorumSatisfied).toBe(true);
    expect(res.leaseTimeline.length).toBeGreaterThanOrEqual(5);
  });

  it("builds a SHA-256 signed JSON Audit Dossier covering Saga, Timers, and Fencing state", () => {
    const saga = new ChronicleRuntime();
    saga.executeOrReplay({
      workflowId: "WF-AUDIT-1",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 150_000,
    });
    const timerRt = new DurableTimerRuntime();
    const timerRes = timerRt.scheduleAndReplay({
      workflowId: "WF-AUDIT-TMR",
      timerId: "T1",
      cronExpression: "*/5 * * * *",
      misfirePolicy: "FIRE_ONCE",
      scheduledAtUnixSeconds: BASE_UNIX,
      sleepDurationSeconds: 300,
      outageDurationSeconds: 900,
      currentTimeUnixSeconds: BASE_UNIX + 1200,
    });
    const fenceRt = new FencingTokenRuntime();
    const fenceRes = fenceRt.execute({
      partitionKey: "LEDGER-SHARD-APAC-01",
      workerId: "worker-us-east-1b",
      region: "us-east-1",
      action: "SIMULATE_SPLIT_BRAIN",
      amountCents: 450_000,
      nowUnixMs: T0_MS,
    });

    const dossier = buildSignedAuditDossier({
      pgEngineMode: "PGLITE_WASM_POSTGRES_17",
      accounts: saga.getAccounts(),
      events: saga.getAllEvents(),
      outbox: saga.getOutbox(),
      timerReplay: timerRes,
      fencingGuard: fenceRes,
    });

    expect(dossier.schemaVersion).toBe("chronicle-audit-v3.0");
    expect(dossier.hashChainAudit.valid).toBe(true);
    expect(dossier.dossierSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(dossier.fencingGuard?.errorCode).toBe(STALE_FENCING_TOKEN_CODE);
    expect(dossier.timerReplay?.firedCount).toBe(1);
  });
});
