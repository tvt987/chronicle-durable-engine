import { describe, expect, it } from "vitest";
import {
  ChronicleRuntime,
  GENESIS_HASH,
  SAGA_STEPS,
  computeEventHash,
  sha256Hex,
  simulateHybridCacheStampede,
  verifyHashChain,
} from "../chronicleEngine";
import { ChroniclePostgresBridge, PRESET_QUERIES } from "../pgliteEngine";
import { DurableTimerRuntime, FencingTokenRuntime } from "../timersFencingEngine";

describe("Chronicle Durable Execution & Saga Engine", () => {
  it("computes standard RFC-compliant SHA-256 hashes", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("chronicle")).toHaveLength(64);
  });

  it("matches .NET 10 ImmutableEventLog canonical SHA-256 hash-chain golden vectors bit-for-bit", () => {
    const expectedH1 = "53d81c62b6c6c7ae46beb3bea79e14ff06b0bfa14b3e8725cda0fff42461df45";
    const expectedH2 = "fc51c98a6e0e255730be1884e9eb6284eb8eb0c79c39f923866773bbe627aaca";
    const expectedH3 = "f3ce4d73189c3e979e5033ee1ffb2a9db7e6c0a8d6d6ddbe0bbdfbcbfca56589";

    const h1 = computeEventHash({
      seqId: 1,
      workflowId: "WF-PARITY-01",
      eventType: "WorkflowStarted",
      stepName: "Orchestrator",
      status: "RUNNING",
      idempotencyKey: "WF-PARITY-01:start:0",
      payloadJson: '{"accountId":"ACC-CONCUNG-01","amountCents":450000}',
      prevHash: GENESIS_HASH,
      timestampIso: "2026-12-04T00:00:00.000Z",
    });

    const h2 = computeEventHash({
      seqId: 2,
      workflowId: "WF-PARITY-01",
      eventType: "ActivityCompleted",
      stepName: "ReserveFunds",
      status: "COMMITTED",
      idempotencyKey: "WF-PARITY-01:step:ReserveFunds",
      payloadJson: '{"step":1,"accountId":"ACC-CONCUNG-01","amountCents":450000}',
      prevHash: h1,
      timestampIso: "2026-12-04T00:00:01.000Z",
    });

    const h3 = sha256Hex(
      `3|LEDGER-SHARD-01|ZombieCommitRejected|StorageFencingGuard|STALE_FENCING_TOKEN|LEDGER-SHARD-01:zombie:worker-ap-southeast-1a:1:1|{"submittedToken":1,"currentEpoch":2}|${h2}|2026-12-04T00:00:02.000Z`
    );

    expect(h1).toBe(expectedH1);
    expect(h2).toBe(expectedH2);
    expect(h3).toBe(expectedH3);
  });

  it("executes 6-step settlement happy path with atomic outbox and intact hash chain", () => {
    const rt = new ChronicleRuntime();
    const res = rt.executeOrReplay({
      workflowId: "WF-HAPPY-1",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 500_000,
    });

    expect(res.finalStatus).toBe("COMPLETED");
    expect(res.stepsExecutedLive).toBe(SAGA_STEPS.length);
    expect(res.stepsReplayedFromLog).toBe(0);
    expect(res.sideEffectCount).toBe(6);
    expect(res.hashChainValid).toBe(true);
    expect(res.account.balanceCents).toBe(24_500_000);
    expect(res.account.reservedCents).toBe(0);
    expect(res.outbox).toHaveLength(1);
    expect(res.outbox[0].state).toBe("PENDING");
    expect(res.events[0].prevHash).toBe(GENESIS_HASH);
  });

  it("recovers from mid-flight worker SIGKILL at steps 2..6 with zero double-debits", () => {
    for (const crashStep of [2, 3, 4, 5, 6]) {
      const rt = new ChronicleRuntime();
      const wfId = `WF-CRASH-${crashStep}`;
      const crashed = rt.executeOrReplay({
        workflowId: wfId,
        accountId: "ACC-CONCUNG-01",
        merchantId: "M-700",
        amountCents: 400_000,
        crashAtStep: crashStep,
      });
      expect(crashed.finalStatus).toBe("CRASHED");
      expect(crashed.stepsExecutedLive).toBe(crashStep - 1);

      const recovered = rt.executeOrReplay({
        workflowId: wfId,
        accountId: "ACC-CONCUNG-01",
        merchantId: "M-700",
        amountCents: 400_000,
      });
      expect(recovered.finalStatus).toBe("COMPLETED");
      expect(recovered.stepsReplayedFromLog).toBe(crashStep - 1);
      expect(recovered.stepsExecutedLive).toBe(6 - (crashStep - 1));
      expect(recovered.sideEffectCount).toBe(6);
      expect(recovered.account.balanceCents).toBe(24_600_000);
      expect(recovered.account.reservedCents).toBe(0);
      expect(recovered.hashChainValid).toBe(true);
    }
  });

  it("replays an already-completed workflow with zero live steps and zero duplicate debits", () => {
    const rt = new ChronicleRuntime();
    const first = rt.executeOrReplay({
      workflowId: "WF-IDEM-DONE",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 300_000,
    });
    const second = rt.executeOrReplay({
      workflowId: "WF-IDEM-DONE",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 300_000,
    });

    expect(first.finalStatus).toBe("COMPLETED");
    expect(second.finalStatus).toBe("COMPLETED");
    expect(second.stepsExecutedLive).toBe(0);
    expect(second.stepsReplayedFromLog).toBe(6);
    expect(second.sideEffectCount).toBe(6);
    expect(second.account.balanceCents).toBe(24_700_000);
  });

  it("unwinds LIFO compensations on poison fault and restores exact account balance", () => {
    const rt = new ChronicleRuntime();
    const res = rt.executeOrReplay({
      workflowId: "WF-POISON-5",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 800_000,
      poisonFaultAtStep: 5,
    });

    expect(res.finalStatus).toBe("COMPENSATED");
    expect(res.compensationsExecuted).toBe(3);
    expect(res.account.balanceCents).toBe(25_000_000);
    expect(res.account.reservedCents).toBe(0);
    const compNames = res.events
      .filter((e) => e.eventType === "CompensationCompleted")
      .map((e) => e.stepName);
    expect(compNames).toEqual(["ReleaseInventory", "RefundLedger", "ReleaseFunds"]);
    expect(res.outbox.some((m) => m.topic === "settlement.compensated")).toBe(true);
  });

  it("replays crash at Step 3 then unwinds LIFO on poison fault at Step 4", () => {
    const rt = new ChronicleRuntime();
    const crashed = rt.executeOrReplay({
      workflowId: "WF-MIX-34",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 350_000,
      crashAtStep: 3,
    });
    expect(crashed.finalStatus).toBe("CRASHED");

    const comp = rt.executeOrReplay({
      workflowId: "WF-MIX-34",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 350_000,
      poisonFaultAtStep: 4,
    });
    expect(comp.finalStatus).toBe("COMPENSATED");
    expect(comp.stepsReplayedFromLog).toBe(2);
    expect(comp.compensationsExecuted).toBe(2);
    expect(comp.account.balanceCents).toBe(25_000_000);
    expect(comp.account.reservedCents).toBe(0);
  });

  it("unwinds only ReserveFunds when poison fault occurs at Step 2", () => {
    const rt = new ChronicleRuntime();
    const res = rt.executeOrReplay({
      workflowId: "WF-POISON-2",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 200_000,
      poisonFaultAtStep: 2,
    });
    expect(res.finalStatus).toBe("COMPENSATED");
    expect(res.compensationsExecuted).toBe(1);
    expect(res.account.balanceCents).toBe(25_000_000);
    expect(res.account.reservedCents).toBe(0);
  });

  it("detects event payload tampering immediately via SHA-256 hash chain", () => {
    const rt = new ChronicleRuntime();
    rt.executeOrReplay({
      workflowId: "WF-TAMPER",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 100_000,
    });
    expect(verifyHashChain(rt.getAllEvents()).valid).toBe(true);

    rt.tamperEventPayload(3, '{"amountCents":999999999}');
    const audit = verifyHashChain(rt.getAllEvents());
    expect(audit.valid).toBe(false);
    expect(audit.brokenAtSeqId).toBe(3);
  });

  it("detects broken prevHash link in event history chain", () => {
    const rt = new ChronicleRuntime();
    rt.executeOrReplay({
      workflowId: "WF-PREV-LINK",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 50_000,
    });
    const forged = rt.getAllEvents();
    forged[2] = { ...forged[2], prevHash: "f".repeat(64) };
    const audit = verifyHashChain(forged);
    expect(audit.valid).toBe(false);
    expect(audit.brokenAtSeqId).toBe(forged[2].seqId);
  });

  it("rejects non-positive amounts and insufficient balances", () => {
    const rt = new ChronicleRuntime();
    expect(() =>
      rt.executeOrReplay({
        workflowId: "WF-ZERO",
        accountId: "ACC-CONCUNG-01",
        merchantId: "M",
        amountCents: 0,
      })
    ).toThrow(/positive/i);

    expect(() =>
      rt.executeOrReplay({
        workflowId: "WF-OVERDRAW",
        accountId: "ACC-CONCUNG-01",
        merchantId: "M",
        amountCents: 999_999_999,
      })
    ).toThrow(/insufficient/i);
  });

  it("auto-provisions ad-hoc accounts cleanly while preserving isolation across accounts", () => {
    const rt = new ChronicleRuntime();
    const res = rt.executeOrReplay({
      workflowId: "WF-ADHOC",
      accountId: "ACC-NEW-99",
      merchantId: "M-NEW",
      amountCents: 250_000,
    });
    expect(res.finalStatus).toBe("COMPLETED");
    expect(res.account.balanceCents).toBe(9_750_000);
    expect(rt.getAccounts().length).toBe(3);
  });

  it("dispatches pending outbox messages and quarantines poison deliveries to DLQ after 3 failures", () => {
    const rt = new ChronicleRuntime();
    rt.executeOrReplay({
      workflowId: "WF-DLQ",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 50_000,
    });
    expect(rt.dispatchPendingOutbox(true)).toBe(0);
    expect(rt.dispatchPendingOutbox(true)).toBe(0);
    expect(rt.dispatchPendingOutbox(true)).toBe(0);
    expect(rt.getOutbox()[0].state).toBe("DEAD_LETTERED");

    rt.executeOrReplay({
      workflowId: "WF-OK-OUTBOX",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 50_000,
    });
    expect(rt.dispatchPendingOutbox(false)).toBe(1);
    expect(rt.getOutbox().find((m) => m.aggregateId === "WF-OK-OUTBOX")?.state).toBe("DISPATCHED");
  });

  it("computes .NET 10 HybridCache stampede coalescing metrics accurately", () => {
    const m = simulateHybridCacheStampede(500, 30);
    expect(m.naiveDbHits).toBe(500);
    expect(m.hybridDbHits).toBe(1);
    expect(m.coalescedRequests).toBe(499);
    expect(m.hybridP99Ms).toBeLessThan(m.naiveP99Ms);
    expect(m.hybridAllocKb).toBeLessThan(m.naiveAllocKb);
  });

  it("clamps HybridCache stampede concurrency and origin latency to safe bounds", () => {
    const low = simulateHybridCacheStampede(1, 0);
    expect(low.concurrentRequests).toBe(16);
    expect(low.hybridDbHits).toBe(1);

    const high = simulateHybridCacheStampede(99999, 999);
    expect(high.concurrentRequests).toBe(2000);
    expect(high.coalescedRequests).toBe(1999);
  });

  it("executes ChroniclePostgresBridge sync and all v3.0 preset SQL queries including timers & fencing audit", async () => {
    const rt = new ChronicleRuntime();
    rt.executeOrReplay({
      workflowId: "WF-SQL-1",
      accountId: "ACC-CONCUNG-01",
      merchantId: "M-700",
      amountCents: 120_000,
    });

    const timers = new DurableTimerRuntime();
    timers.scheduleAndReplay({
      workflowId: "WF-SQL-TMR",
      timerId: "TMR-1",
      cronExpression: "*/5 * * * *",
      misfirePolicy: "FIRE_ONCE",
      scheduledAtUnixSeconds: 1764806400,
      sleepDurationSeconds: 300,
      outageDurationSeconds: 900,
      currentTimeUnixSeconds: 1764806400 + 1200,
    });

    const fencing = new FencingTokenRuntime();
    fencing.execute({
      partitionKey: "LEDGER-SHARD-01",
      workerId: "worker-us-1b",
      region: "us-east-1",
      action: "SIMULATE_SPLIT_BRAIN",
      amountCents: 450_000,
      nowUnixMs: 1_764_806_400_000,
    });

    const pg = new ChroniclePostgresBridge();
    await pg.init();
    await pg.syncState(
      rt.getAccounts(),
      rt.getAllEvents(),
      rt.getOutbox(),
      timers.getCheckpoints(),
      fencing.getAllTimelineEntries()
    );

    const resEvents = await pg.runQuery(PRESET_QUERIES[0].sql);
    expect(resEvents.error).toBeUndefined();
    expect(resEvents.rowCount).toBeGreaterThan(0);

    const resLedger = await pg.runQuery(PRESET_QUERIES[3].sql);
    expect(resLedger.error).toBeUndefined();
    expect(resLedger.rowCount).toBe(2);

    const resFencing = await pg.runQuery(PRESET_QUERIES[5].sql);
    expect(resFencing.error).toBeUndefined();
    expect(resFencing.rowCount).toBeGreaterThanOrEqual(4);
  }, 15_000);
});
