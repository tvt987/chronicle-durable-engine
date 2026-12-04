import type { LedgerAccount, OutboxRecord, WorkflowEventRecord } from "./chronicleEngine";
import type { FencingLeaseTimelineEntry, TimerCheckpointRecord } from "./timersFencingEngine";

export interface SqlQueryOutput {
  columns: string[];
  rows: Record<string, unknown>[];
  elapsedMs: number;
  engineMode: "PGLITE_WASM_POSTGRES_17" | "FALLBACK_MEMORY";
  rowCount: number;
  error?: string;
}

export const PRESET_QUERIES: { id: string; label: string; labelVi: string; sql: string }[] = [
  {
    id: "events",
    label: "Event History (Hash Chain)",
    labelVi: "Lịch sử sự kiện (Chuỗi Hash)",
    sql: `SELECT seq_id, workflow_id, event_type, step_name, status, LEFT(sha256_hash, 14) AS hash_prefix
FROM workflow_events
ORDER BY seq_id DESC
LIMIT 20;`,
  },
  {
    id: "explain",
    label: "EXPLAIN ANALYZE (Real PG Planner)",
    labelVi: "EXPLAIN ANALYZE (PG17 Planner thật)",
    sql: `EXPLAIN ANALYZE
SELECT workflow_id, COUNT(*) AS event_cnt, MAX(seq_id) AS latest_seq
FROM workflow_events
GROUP BY workflow_id
ORDER BY latest_seq DESC;`,
  },
  {
    id: "outbox",
    label: "Transactional Outbox (JSONB)",
    labelVi: "Bảng Outbox Nguyên tử (JSONB)",
    sql: `SELECT message_id, aggregate_id, topic, state, attempts, payload->>'workflowId' AS wf_ref
FROM outbox_messages
ORDER BY created_at DESC;`,
  },
  {
    id: "ledger",
    label: "Ledger Accounts & Optimistic RowVersion",
    labelVi: "Tài khoản Sổ cái & RowVersion",
    sql: `SELECT account_id, owner_name,
       ROUND(balance_cents / 100.0, 2) AS balance_usd,
       ROUND(reserved_cents / 100.0, 2) AS reserved_usd,
       row_version
FROM ledger_accounts
ORDER BY account_id;`,
  },
  {
    id: "window",
    label: "CTE + Window Analytics",
    labelVi: "Phân tích CTE + Window SQL",
    sql: `WITH step_stats AS (
  SELECT step_name, event_type, COUNT(*) AS hits
  FROM workflow_events
  GROUP BY step_name, event_type
)
SELECT step_name, event_type, hits,
       SUM(hits) OVER (PARTITION BY step_name) AS step_total
FROM step_stats
ORDER BY step_total DESC, hits DESC;`,
  },
  {
    id: "fencing",
    label: "Fencing Guard & Timer Audit (v3.0)",
    labelVi: "Kiểm toán Fencing Guard & Timer (v3.0)",
    sql: `SELECT entry_id, worker_id, region, epoch_token, event_kind, outcome
FROM fencing_audit_log
ORDER BY entry_id DESC
LIMIT 15;`,
  },
];

interface PGliteLike {
  exec(sql: string): Promise<unknown>;
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; fields: { name: string }[] }>;
}

/**
 * Real in-browser PostgreSQL backed by @electric-sql/pglite (WASM Postgres 17).
 * Falls back cleanly only in headless jsdom environments without WASM fetch support.
 */
export class ChroniclePostgresBridge {
  private db: PGliteLike | null = null;
  private mode: "PGLITE_WASM_POSTGRES_17" | "FALLBACK_MEMORY" = "FALLBACK_MEMORY";
  private initPromise: Promise<void> | null = null;
  private lastAccounts: LedgerAccount[] = [];
  private lastEvents: WorkflowEventRecord[] = [];
  private lastOutbox: OutboxRecord[] = [];
  private lastTimers: TimerCheckpointRecord[] = [];
  private lastFencing: FencingLeaseTimelineEntry[] = [];

  getEngineMode(): "PGLITE_WASM_POSTGRES_17" | "FALLBACK_MEMORY" {
    return this.mode;
  }

  async init(): Promise<"PGLITE_WASM_POSTGRES_17" | "FALLBACK_MEMORY"> {
    if (this.initPromise) {
      await this.initPromise;
      return this.mode;
    }
    this.initPromise = (async () => {
      try {
        const mod = await import("@electric-sql/pglite");
        const instance = new mod.PGlite() as unknown as PGliteLike;
        await instance.exec(`
          CREATE TABLE IF NOT EXISTS ledger_accounts (
            account_id TEXT PRIMARY KEY,
            owner_name TEXT NOT NULL,
            balance_cents BIGINT NOT NULL,
            reserved_cents BIGINT NOT NULL,
            row_version INT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS workflow_events (
            seq_id INT PRIMARY KEY,
            workflow_id TEXT NOT NULL,
            event_type TEXT NOT NULL,
            step_name TEXT NOT NULL,
            status TEXT NOT NULL,
            idempotency_key TEXT UNIQUE NOT NULL,
            payload JSONB NOT NULL,
            prev_hash TEXT NOT NULL,
            sha256_hash TEXT NOT NULL,
            created_at TEXT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_wf_events_wf ON workflow_events(workflow_id, seq_id);
          CREATE TABLE IF NOT EXISTS outbox_messages (
            message_id TEXT PRIMARY KEY,
            aggregate_id TEXT NOT NULL,
            topic TEXT NOT NULL,
            payload JSONB NOT NULL,
            state TEXT NOT NULL,
            attempts INT NOT NULL,
            last_error TEXT,
            created_at TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS durable_timers (
            timer_key TEXT PRIMARY KEY,
            workflow_id TEXT NOT NULL,
            timer_id TEXT NOT NULL,
            cron_expression TEXT,
            fire_at_unix BIGINT NOT NULL,
            wheel_slot INT NOT NULL,
            wheel_round INT NOT NULL,
            fired BOOLEAN NOT NULL
          );
          CREATE TABLE IF NOT EXISTS fencing_audit_log (
            entry_id INT PRIMARY KEY,
            timestamp_unix_ms BIGINT NOT NULL,
            worker_id TEXT NOT NULL,
            region TEXT NOT NULL,
            epoch_token INT NOT NULL,
            event_kind TEXT NOT NULL,
            outcome TEXT NOT NULL,
            detail TEXT NOT NULL
          );
        `);
        this.db = instance;
        this.mode = "PGLITE_WASM_POSTGRES_17";
      } catch {
        this.db = null;
        this.mode = "FALLBACK_MEMORY";
      }
    })();
    await this.initPromise;
    return this.mode;
  }

  async syncState(
    accounts: LedgerAccount[],
    events: WorkflowEventRecord[],
    outbox: OutboxRecord[],
    timers: TimerCheckpointRecord[] = [],
    fencingEntries: FencingLeaseTimelineEntry[] = []
  ): Promise<void> {
    this.lastAccounts = accounts;
    this.lastEvents = events;
    this.lastOutbox = outbox;
    this.lastTimers = timers;
    this.lastFencing = fencingEntries;
    if (!this.db) return;

    await this.db.exec("BEGIN;");
    try {
      await this.db.exec(
        "DELETE FROM outbox_messages; DELETE FROM workflow_events; DELETE FROM ledger_accounts; DELETE FROM durable_timers; DELETE FROM fencing_audit_log;"
      );
      for (const a of accounts) {
        await this.db.query(
          "INSERT INTO ledger_accounts(account_id, owner_name, balance_cents, reserved_cents, row_version) VALUES ($1,$2,$3,$4,$5)",
          [a.accountId, a.ownerName, a.balanceCents, a.reservedCents, a.rowVersion]
        );
      }
      for (const e of events) {
        await this.db.query(
          `INSERT INTO workflow_events(seq_id, workflow_id, event_type, step_name, status, idempotency_key, payload, prev_hash, sha256_hash, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)`,
          [
            e.seqId,
            e.workflowId,
            e.eventType,
            e.stepName,
            e.status,
            e.idempotencyKey,
            e.payloadJson,
            e.prevHash,
            e.sha256Hash,
            e.timestampIso,
          ]
        );
      }
      for (const m of outbox) {
        await this.db.query(
          `INSERT INTO outbox_messages(message_id, aggregate_id, topic, payload, state, attempts, last_error, created_at)
           VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)`,
          [m.messageId, m.aggregateId, m.topic, m.payloadJson, m.state, m.attempts, m.lastError, m.createdAt]
        );
      }
      for (const t of timers) {
        await this.db.query(
          `INSERT INTO durable_timers(timer_key, workflow_id, timer_id, cron_expression, fire_at_unix, wheel_slot, wheel_round, fired)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            `${t.workflowId}:${t.timerId}`,
            t.workflowId,
            t.timerId,
            t.cronExpression,
            t.fireAtUnixSeconds,
            t.wheelSlot,
            t.wheelRound,
            t.fired,
          ]
        );
      }
      for (let i = 0; i < fencingEntries.length; i++) {
        const f = fencingEntries[i];
        await this.db.query(
          `INSERT INTO fencing_audit_log(entry_id, timestamp_unix_ms, worker_id, region, epoch_token, event_kind, outcome, detail)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [i + 1, f.timestampUnixMs, f.workerId, f.region, f.epochToken, f.eventKind, f.outcome, f.detail]
        );
      }
      await this.db.exec("COMMIT;");
    } catch (err) {
      await this.db.exec("ROLLBACK;");
      throw err;
    }
  }

  async runQuery(sql: string): Promise<SqlQueryOutput> {
    const t0 = performance.now();
    if (!this.db) {
      const low = sql.toLowerCase();
      let rows: Record<string, unknown>[] = [];
      if (low.includes("fencing_audit_log")) {
        rows = this.lastFencing.map((f, idx) => ({
          entry_id: idx + 1,
          worker_id: f.workerId,
          region: f.region,
          epoch_token: f.epochToken,
          event_kind: f.eventKind,
          outcome: f.outcome,
        }));
      } else if (low.includes("durable_timers")) {
        rows = this.lastTimers.map((t) => ({
          workflow_id: t.workflowId,
          timer_id: t.timerId,
          cron_expression: t.cronExpression,
          wheel_slot: t.wheelSlot,
          fired: t.fired,
        }));
      } else if (low.includes("outbox")) {
        rows = this.lastOutbox.map((m) => ({
          message_id: m.messageId,
          aggregate_id: m.aggregateId,
          topic: m.topic,
          state: m.state,
          attempts: m.attempts,
        }));
      } else if (low.includes("ledger_accounts")) {
        rows = this.lastAccounts.map((a) => ({
          account_id: a.accountId,
          owner_name: a.ownerName,
          balance_usd: (a.balanceCents / 100).toFixed(2),
          reserved_usd: (a.reservedCents / 100).toFixed(2),
          row_version: a.rowVersion,
        }));
      } else {
        rows = this.lastEvents.slice(-20).reverse().map((e) => ({
          seq_id: e.seqId,
          workflow_id: e.workflowId,
          event_type: e.eventType,
          step_name: e.stepName,
          status: e.status,
          hash_prefix: e.sha256Hash.slice(0, 14),
        }));
      }
      const columns = rows.length > 0 ? Object.keys(rows[0]) : ["info"];
      return {
        columns,
        rows,
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
        engineMode: "FALLBACK_MEMORY",
        rowCount: rows.length,
      };
    }

    try {
      const res = await this.db.query<Record<string, unknown>>(sql);
      const columns =
        res.fields && res.fields.length > 0
          ? res.fields.map((f) => f.name)
          : res.rows.length > 0
            ? Object.keys(res.rows[0])
            : [];
      return {
        columns,
        rows: res.rows,
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
        engineMode: "PGLITE_WASM_POSTGRES_17",
        rowCount: res.rows.length,
      };
    } catch (err) {
      return {
        columns: [],
        rows: [],
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
        engineMode: "PGLITE_WASM_POSTGRES_17",
        rowCount: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
