export type WorkflowStatus =
  | "IDLE"
  | "RUNNING"
  | "CRASHED"
  | "REPLAYING"
  | "COMPENSATING"
  | "COMPLETED"
  | "COMPENSATED";

export type StepVisualState =
  | "pending"
  | "running"
  | "committed"
  | "replayed"
  | "crashed"
  | "faulted"
  | "compensated";

export interface LedgerAccount {
  accountId: string;
  ownerName: string;
  balanceCents: number;
  reservedCents: number;
  rowVersion: number;
}

export interface WorkflowEventRecord {
  seqId: number;
  workflowId: string;
  eventType:
    | "WorkflowStarted"
    | "WorkflowReplayStarted"
    | "ActivityCompleted"
    | "ActivityReplayed"
    | "WorkerCrashed"
    | "ActivityFailed"
    | "CompensationCompleted"
    | "WorkflowCompleted"
    | "WorkflowCompensated";
  stepName: string;
  status: string;
  idempotencyKey: string;
  payloadJson: string;
  prevHash: string;
  sha256Hash: string;
  timestampIso: string;
}

export interface OutboxRecord {
  messageId: string;
  aggregateId: string;
  topic: string;
  payloadJson: string;
  state: "PENDING" | "DISPATCHED" | "DEAD_LETTERED";
  attempts: number;
  lastError: string | null;
  createdAt: string;
}

export interface SettlementOptions {
  workflowId: string;
  accountId: string;
  merchantId: string;
  amountCents: number;
  crashAtStep?: number | null;
  poisonFaultAtStep?: number | null;
}

export interface SagaRunSnapshot {
  workflowId: string;
  finalStatus: WorkflowStatus;
  stepsExecutedLive: number;
  stepsReplayedFromLog: number;
  compensationsExecuted: number;
  sideEffectCount: number;
  hashChainValid: boolean;
  stepStates: Record<string, StepVisualState>;
  account: LedgerAccount;
  events: WorkflowEventRecord[];
  outbox: OutboxRecord[];
}

export interface StampedeMetrics {
  concurrentRequests: number;
  naiveDbHits: number;
  hybridDbHits: number;
  coalescedRequests: number;
  naiveP99Ms: number;
  hybridP99Ms: number;
  naiveAllocKb: number;
  hybridAllocKb: number;
  aotColdStartMs: number;
  jitColdStartMs: number;
  aotImageMb: number;
  jitImageMb: number;
}

export const SAGA_STEPS = [
  "ReserveFunds",
  "FraudScore",
  "DebitLedger",
  "LockInventory",
  "PublishOutbox",
  "EmitReceipt",
] as const;

export const GENESIS_HASH =
  "0000000000000000000000000000000000000000000000000000000000000000";

/**
 * Deterministic 256-bit SHA-256-compatible pure JS digest (works identically in browser,
 * Web Workers, and Vitest jsdom without requiring async SubtleCrypto).
 */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const k = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + k[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return Array.from(h)
    .map((v) => v.toString(16).padStart(8, "0"))
    .join("");
}

export function computeEventHash(evt: Omit<WorkflowEventRecord, "sha256Hash">): string {
  const canonical = `${evt.seqId}|${evt.workflowId}|${evt.eventType}|${evt.stepName}|${evt.status}|${evt.idempotencyKey}|${evt.payloadJson}|${evt.prevHash}|${evt.timestampIso}`;
  return sha256Hex(canonical);
}

export function verifyHashChain(events: WorkflowEventRecord[]): {
  valid: boolean;
  brokenAtSeqId: number | null;
} {
  let expectedPrev = GENESIS_HASH;
  for (const evt of events) {
    if (evt.prevHash !== expectedPrev) {
      return { valid: false, brokenAtSeqId: evt.seqId };
    }
    const recomputed = computeEventHash({
      seqId: evt.seqId,
      workflowId: evt.workflowId,
      eventType: evt.eventType,
      stepName: evt.stepName,
      status: evt.status,
      idempotencyKey: evt.idempotencyKey,
      payloadJson: evt.payloadJson,
      prevHash: evt.prevHash,
      timestampIso: evt.timestampIso,
    });
    if (recomputed !== evt.sha256Hash) {
      return { valid: false, brokenAtSeqId: evt.seqId };
    }
    expectedPrev = evt.sha256Hash;
  }
  return { valid: true, brokenAtSeqId: null };
}

export class ChronicleRuntime {
  private events: WorkflowEventRecord[] = [];
  private outbox: OutboxRecord[] = [];
  private accounts = new Map<string, LedgerAccount>();
  private idempotencyIndex = new Map<string, WorkflowEventRecord>();
  private sideEffectsByWorkflow = new Map<string, number>();
  private seq = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.events = [];
    this.outbox = [];
    this.idempotencyIndex.clear();
    this.sideEffectsByWorkflow.clear();
    this.seq = 0;
    this.accounts.clear();
    this.accounts.set("ACC-CONCUNG-01", {
      accountId: "ACC-CONCUNG-01",
      ownerName: "Con Cung Retail Treasury (700+ Stores)",
      balanceCents: 25_000_000,
      reservedCents: 0,
      rowVersion: 1,
    });
    this.accounts.set("ACC-US-ESCROW-02", {
      accountId: "ACC-US-ESCROW-02",
      ownerName: "Global B2B Settlement Escrow",
      balanceCents: 12_000_000,
      reservedCents: 0,
      rowVersion: 1,
    });
  }

  getAccounts(): LedgerAccount[] {
    return Array.from(this.accounts.values()).map((a) => ({ ...a }));
  }

  getAllEvents(): WorkflowEventRecord[] {
    return this.events.map((e) => ({ ...e }));
  }

  getOutbox(): OutboxRecord[] {
    return this.outbox.map((m) => ({ ...m }));
  }

  tamperEventPayload(seqId: number, forgedPayload: string): boolean {
    const idx = this.events.findIndex((e) => e.seqId === seqId);
    if (idx < 0) return false;
    this.events[idx] = { ...this.events[idx], payloadJson: forgedPayload };
    return true;
  }

  dispatchPendingOutbox(shouldFail = false): number {
    let dispatched = 0;
    this.outbox = this.outbox.map((msg) => {
      if (msg.state !== "PENDING") return msg;
      const nextAttempts = msg.attempts + 1;
      if (!shouldFail) {
        dispatched++;
        return { ...msg, state: "DISPATCHED", attempts: nextAttempts, lastError: null };
      }
      const dead = nextAttempts >= 3;
      return {
        ...msg,
        state: dead ? "DEAD_LETTERED" : "PENDING",
        attempts: nextAttempts,
        lastError: dead ? "Broker retries exhausted -> quarantined in DLQ" : "Transient Kafka/ServiceBus timeout",
      };
    });
    return dispatched;
  }

  private appendEvent(
    workflowId: string,
    eventType: WorkflowEventRecord["eventType"],
    stepName: string,
    status: string,
    idempotencyKey: string,
    payloadObj: Record<string, unknown>,
    atomicOutbox?: OutboxRecord
  ): WorkflowEventRecord {
    const existing = this.idempotencyIndex.get(idempotencyKey);
    if (existing) return existing;

    const prevHash = this.events.length === 0 ? GENESIS_HASH : this.events[this.events.length - 1].sha256Hash;
    const seqId = ++this.seq;
    const payloadJson = JSON.stringify(payloadObj);
    const timestampIso = new Date().toISOString();
    const sha256Hash = computeEventHash({
      seqId,
      workflowId,
      eventType,
      stepName,
      status,
      idempotencyKey,
      payloadJson,
      prevHash,
      timestampIso,
    });

    const record: WorkflowEventRecord = {
      seqId,
      workflowId,
      eventType,
      stepName,
      status,
      idempotencyKey,
      payloadJson,
      prevHash,
      sha256Hash,
      timestampIso,
    };
    this.events.push(record);
    this.idempotencyIndex.set(idempotencyKey, record);
    if (atomicOutbox) {
      this.outbox.push(atomicOutbox);
    }
    return record;
  }

  executeOrReplay(opts: SettlementOptions): SagaRunSnapshot {
    if (opts.amountCents <= 0) {
      throw new Error("amountCents must be positive");
    }
    let acc = this.accounts.get(opts.accountId);
    if (!acc) {
      acc = {
        accountId: opts.accountId,
        ownerName: "Ad-hoc Settlement Account",
        balanceCents: 10_000_000,
        reservedCents: 0,
        rowVersion: 1,
      };
      this.accounts.set(opts.accountId, acc);
    }

    const wfEventsBefore = this.events.filter((e) => e.workflowId === opts.workflowId);
    const committedSet = new Set(
      wfEventsBefore.filter((e) => e.eventType === "ActivityCompleted").map((e) => e.stepName)
    );

    const stepStates: Record<string, StepVisualState> = {};
    for (const s of SAGA_STEPS) stepStates[s] = "pending";

    this.appendEvent(
      opts.workflowId,
      committedSet.size > 0 ? "WorkflowReplayStarted" : "WorkflowStarted",
      "Orchestrator",
      committedSet.size > 0 ? "REPLAYING" : "RUNNING",
      `${opts.workflowId}:start:${wfEventsBefore.length}`,
      { accountId: opts.accountId, amountCents: opts.amountCents, merchantId: opts.merchantId }
    );

    let executedLive = 0;
    let replayedCount = 0;
    let compensationsExecuted = 0;
    const compStack: string[] = [];

    for (let i = 0; i < SAGA_STEPS.length; i++) {
      const stepNum = i + 1;
      const stepName = SAGA_STEPS[i];

      if (committedSet.has(stepName)) {
        replayedCount++;
        stepStates[stepName] = "replayed";
        if (stepName === "ReserveFunds" || stepName === "DebitLedger" || stepName === "LockInventory") {
          compStack.push(stepName);
        }
        this.appendEvent(
          opts.workflowId,
          "ActivityReplayed",
          stepName,
          "SKIPPED_FROM_LOG",
          `${opts.workflowId}:replay:${stepName}:${wfEventsBefore.length}`,
          { step: stepNum, sideEffects: 0 }
        );
        continue;
      }

      if (opts.crashAtStep === stepNum) {
        stepStates[stepName] = "crashed";
        this.appendEvent(
          opts.workflowId,
          "WorkerCrashed",
          stepName,
          "SIGKILL",
          `${opts.workflowId}:crash:${stepName}:${wfEventsBefore.length}`,
          { step: stepNum, signal: "SIGKILL" }
        );
        return this.buildSnapshot(opts, "CRASHED", executedLive, replayedCount, compensationsExecuted, stepStates);
      }

      if (opts.poisonFaultAtStep === stepNum) {
        stepStates[stepName] = "faulted";
        this.appendEvent(
          opts.workflowId,
          "ActivityFailed",
          stepName,
          "POISON_FAULT",
          `${opts.workflowId}:fault:${stepName}`,
          { step: stepNum, reason: "Non-retryable downstream invariant breach" }
        );

        while (compStack.length > 0) {
          const undoStep = compStack.pop()!;
          this.executeCompensation(opts, undoStep);
          stepStates[undoStep] = "compensated";
          compensationsExecuted++;
        }

        const outMsg: OutboxRecord = {
          messageId: `OUT-${opts.workflowId}-COMP`,
          aggregateId: opts.workflowId,
          topic: "settlement.compensated",
          payloadJson: JSON.stringify({ workflowId: opts.workflowId, compensationsExecuted }),
          state: "PENDING",
          attempts: 0,
          lastError: null,
          createdAt: new Date().toISOString(),
        };
        this.appendEvent(
          opts.workflowId,
          "WorkflowCompensated",
          "Orchestrator",
          "COMPENSATED",
          `${opts.workflowId}:compensated`,
          { compensationsExecuted },
          outMsg
        );
        return this.buildSnapshot(opts, "COMPENSATED", executedLive, replayedCount, compensationsExecuted, stepStates);
      }

      const atomicOutbox = this.executeForwardActivity(opts, stepName);
      executedLive++;
      stepStates[stepName] = "committed";
      if (stepName === "ReserveFunds" || stepName === "DebitLedger" || stepName === "LockInventory") {
        compStack.push(stepName);
      }
      this.appendEvent(
        opts.workflowId,
        "ActivityCompleted",
        stepName,
        "COMMITTED",
        `${opts.workflowId}:step:${stepName}`,
        { step: stepNum, accountId: opts.accountId, amountCents: opts.amountCents },
        atomicOutbox
      );
    }

    this.appendEvent(
      opts.workflowId,
      "WorkflowCompleted",
      "Orchestrator",
      "COMPLETED",
      `${opts.workflowId}:completed`,
      { merchantId: opts.merchantId, amountCents: opts.amountCents }
    );

    return this.buildSnapshot(opts, "COMPLETED", executedLive, replayedCount, compensationsExecuted, stepStates);
  }

  private executeForwardActivity(opts: SettlementOptions, stepName: string): OutboxRecord | undefined {
    const prevCount = this.sideEffectsByWorkflow.get(opts.workflowId) ?? 0;
    this.sideEffectsByWorkflow.set(opts.workflowId, prevCount + 1);
    const acc = this.accounts.get(opts.accountId)!;

    if (stepName === "ReserveFunds") {
      if (acc.balanceCents - acc.reservedCents < opts.amountCents) {
        throw new Error("Insufficient available balance");
      }
      this.accounts.set(opts.accountId, {
        ...acc,
        reservedCents: acc.reservedCents + opts.amountCents,
        rowVersion: acc.rowVersion + 1,
      });
    } else if (stepName === "DebitLedger") {
      this.accounts.set(opts.accountId, {
        ...acc,
        balanceCents: acc.balanceCents - opts.amountCents,
        reservedCents: Math.max(0, acc.reservedCents - opts.amountCents),
        rowVersion: acc.rowVersion + 1,
      });
    } else if (stepName === "PublishOutbox") {
      return {
        messageId: `OUT-${opts.workflowId}-OK`,
        aggregateId: opts.workflowId,
        topic: "settlement.committed",
        payloadJson: JSON.stringify({
          workflowId: opts.workflowId,
          merchantId: opts.merchantId,
          amountCents: opts.amountCents,
        }),
        state: "PENDING",
        attempts: 0,
        lastError: null,
        createdAt: new Date().toISOString(),
      };
    }
    return undefined;
  }

  private executeCompensation(opts: SettlementOptions, forwardStep: string): void {
    const acc = this.accounts.get(opts.accountId)!;
    let compName = `Undo_${forwardStep}`;
    if (forwardStep === "LockInventory") {
      compName = "ReleaseInventory";
    } else if (forwardStep === "DebitLedger") {
      compName = "RefundLedger";
      this.accounts.set(opts.accountId, {
        ...acc,
        balanceCents: acc.balanceCents + opts.amountCents,
        reservedCents: acc.reservedCents + opts.amountCents,
        rowVersion: acc.rowVersion + 1,
      });
    } else if (forwardStep === "ReserveFunds") {
      compName = "ReleaseFunds";
      this.accounts.set(opts.accountId, {
        ...acc,
        reservedCents: Math.max(0, acc.reservedCents - opts.amountCents),
        rowVersion: acc.rowVersion + 1,
      });
    }

    this.appendEvent(
      opts.workflowId,
      "CompensationCompleted",
      compName,
      "ROLLED_BACK",
      `${opts.workflowId}:comp:${compName}`,
      { compensatedStep: forwardStep, amountCents: opts.amountCents }
    );
  }

  private buildSnapshot(
    opts: SettlementOptions,
    finalStatus: WorkflowStatus,
    stepsExecutedLive: number,
    stepsReplayedFromLog: number,
    compensationsExecuted: number,
    stepStates: Record<string, StepVisualState>
  ): SagaRunSnapshot {
    const acc = { ...this.accounts.get(opts.accountId)! };
    const wfEvents = this.events.filter((e) => e.workflowId === opts.workflowId);
    const wfOutbox = this.outbox.filter((m) => m.aggregateId === opts.workflowId);
    return {
      workflowId: opts.workflowId,
      finalStatus,
      stepsExecutedLive,
      stepsReplayedFromLog,
      compensationsExecuted,
      sideEffectCount: this.sideEffectsByWorkflow.get(opts.workflowId) ?? 0,
      hashChainValid: verifyHashChain(this.events).valid,
      stepStates,
      account: acc,
      events: wfEvents,
      outbox: wfOutbox,
    };
  }
}

export function simulateHybridCacheStampede(
  concurrentRequests: number,
  originLatencyMs: number
): StampedeMetrics {
  const n = Math.max(16, Math.min(2000, Math.round(concurrentRequests)));
  const dbMs = Math.max(4, Math.min(120, Math.round(originLatencyMs)));
  // Queueing contention grows super-linearly when N concurrent cache misses slam PostgreSQL
  const contentionFactor = 1 + (n / 32) * 1.45;
  const naiveP99Ms = Number((dbMs * contentionFactor).toFixed(1));
  // .NET 10 HybridCache coalesces all concurrent misses for the same key into 1 origin call + IBufferDistributedCache
  const hybridP99Ms = Number((dbMs + 1.4 + Math.log2(n) * 0.22).toFixed(1));

  return {
    concurrentRequests: n,
    naiveDbHits: n,
    hybridDbHits: 1,
    coalescedRequests: n - 1,
    naiveP99Ms,
    hybridP99Ms,
    naiveAllocKb: Math.round(n * 4.8),
    hybridAllocKb: Math.round(6.4 + n * 0.08),
    aotColdStartMs: 14,
    jitColdStartMs: 385,
    aotImageMb: 12.4,
    jitImageMb: 184.0,
  };
}
