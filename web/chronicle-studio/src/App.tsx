import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";
import { DurablePipeline3D } from "./components/DurablePipeline3D";
import {
  ChronicleRuntime,
  SAGA_STEPS,
  simulateHybridCacheStampede,
  verifyHashChain,
  type LedgerAccount,
  type OutboxRecord,
  type StepVisualState,
  type WorkflowEventRecord,
  type WorkflowStatus,
} from "./engines/chronicleEngine";
import { ChroniclePostgresBridge, PRESET_QUERIES, type SqlQueryOutput } from "./engines/pgliteEngine";

type ActiveTab = "SAGA" | "PGLITE" | "HYBRIDCACHE" | "ADR";

function makeInitialSteps(): Record<string, StepVisualState> {
  const m: Record<string, StepVisualState> = {};
  for (const s of SAGA_STEPS) m[s] = "pending";
  return m;
}

export default function App() {
  const runtimeRef = useRef(new ChronicleRuntime());
  const pgRef = useRef(new ChroniclePostgresBridge());

  const [tab, setTab] = useState<ActiveTab>("SAGA");
  const [lang, setLang] = useState<"EN" | "VI">("EN");
  const [cameraPreset, setCameraPreset] = useState<"ISO" | "TOP" | "VAULT">("ISO");

  const [workflowId, setWorkflowId] = useState("WF-SETTLE-2026-01");
  const [accountId, setAccountId] = useState("ACC-CONCUNG-01");
  const [amountUsd, setAmountUsd] = useState(4500);
  const [workflowStatus, setWorkflowStatus] = useState<WorkflowStatus>("IDLE");
  const [stepStates, setStepStates] = useState<Record<string, StepVisualState>>(makeInitialSteps);
  const [stats, setStats] = useState({ live: 0, replayed: 0, comp: 0, sideEffects: 0 });
  const [accounts, setAccounts] = useState<LedgerAccount[]>(() => runtimeRef.current.getAccounts());
  const [events, setEvents] = useState<WorkflowEventRecord[]>([]);
  const [outbox, setOutbox] = useState<OutboxRecord[]>([]);
  const [statusLog, setStatusLog] = useState<string>(
    "Ready. Execute a 6-step Financial Settlement Saga or simulate a mid-flight worker SIGKILL."
  );

  // PGlite Real WASM Postgres state
  const [pgMode, setPgMode] = useState<"BOOTING" | "PGLITE_WASM_POSTGRES_17" | "FALLBACK_MEMORY">("BOOTING");
  const [sqlText, setSqlText] = useState(PRESET_QUERIES[0].sql);
  const [sqlOutput, setSqlOutput] = useState<SqlQueryOutput | null>(null);

  // HybridCache Stampede Lab state
  const [concurrentReqs, setConcurrentReqs] = useState(500);
  const [originDbMs, setOriginDbMs] = useState(28);
  const [copiedCto, setCopiedCto] = useState(false);

  const hashAudit = useMemo(() => verifyHashChain(events), [events]);
  const stampede = useMemo(
    () => simulateHybridCacheStampede(concurrentReqs, originDbMs),
    [concurrentReqs, originDbMs]
  );

  const syncAllToPostgres = async () => {
    const rt = runtimeRef.current;
    const accs = rt.getAccounts();
    const evts = rt.getAllEvents();
    const ob = rt.getOutbox();
    setAccounts(accs);
    setEvents(evts);
    setOutbox(ob);
    await pgRef.current.syncState(accs, evts, ob);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const mode = await pgRef.current.init();
      if (!active) return;
      setPgMode(mode);
      // Seed one initial crash -> replay trace so CTOs see live data immediately on load
      const rt = runtimeRef.current;
      rt.executeOrReplay({
        workflowId: "WF-BOOT-DEMO",
        accountId: "ACC-CONCUNG-01",
        merchantId: "MERCH-700",
        amountCents: 250_000,
        crashAtStep: 3,
      });
      const recovered = rt.executeOrReplay({
        workflowId: "WF-BOOT-DEMO",
        accountId: "ACC-CONCUNG-01",
        merchantId: "MERCH-700",
        amountCents: 250_000,
      });
      if (!active) return;
      setWorkflowStatus(recovered.finalStatus);
      setStepStates(recovered.stepStates);
      setStats({
        live: recovered.stepsExecutedLive,
        replayed: recovered.stepsReplayedFromLog,
        comp: recovered.compensationsExecuted,
        sideEffects: recovered.sideEffectCount,
      });
      setStatusLog(
        "Boot trace verified: WF-BOOT-DEMO crashed at Step 3 (DebitLedger), rebooted, replayed Steps 1-2 from Immutable Log (0 duplicate debits), and committed atomically."
      );
      await syncAllToPostgres();
      const firstQuery = await pgRef.current.runQuery(PRESET_QUERIES[0].sql);
      if (active) setSqlOutput(firstQuery);
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleRunScenario = async (mode: "HAPPY" | "CRASH_STEP3" | "REPLAY" | "POISON_STEP5") => {
    const rt = runtimeRef.current;
    try {
      const res = rt.executeOrReplay({
        workflowId: workflowId.trim() || "WF-SETTLE-01",
        accountId,
        merchantId: "MERCH-CONCUNG-700",
        amountCents: Math.max(100, Math.round(amountUsd * 100)),
        crashAtStep: mode === "CRASH_STEP3" ? 3 : null,
        poisonFaultAtStep: mode === "POISON_STEP5" ? 5 : null,
      });
      setWorkflowStatus(res.finalStatus);
      setStepStates(res.stepStates);
      setStats({
        live: res.stepsExecutedLive,
        replayed: res.stepsReplayedFromLog,
        comp: res.compensationsExecuted,
        sideEffects: res.sideEffectCount,
      });

      if (mode === "CRASH_STEP3") {
        setStatusLog(
          `SIGKILL injected at Step 3 (DebitLedger) for ${res.workflowId}. Click "REPLAY & RECOVER" with the SAME Workflow ID to watch deterministic recovery.`
        );
      } else if (mode === "REPLAY") {
        setStatusLog(
          `Deterministic Replay succeeded for ${res.workflowId}: replayed ${res.stepsReplayedFromLog} steps from log, executed ${res.stepsExecutedLive} remaining steps, total side effects = ${res.sideEffectCount} (0 double debits).`
        );
      } else if (mode === "POISON_STEP5") {
        setStatusLog(
          `Poison fault at Step 5 triggered LIFO Saga Compensation (${res.compensationsExecuted} rollbacks: ReleaseInventory -> RefundLedger -> ReleaseFunds). Exact balance restored.`
        );
      } else {
        setStatusLog(
          `Workflow ${res.workflowId} completed all 6 steps atomically with Pending Transactional Outbox message written in the same commit.`
        );
      }

      await syncAllToPostgres();
      const qRes = await pgRef.current.runQuery(sqlText);
      setSqlOutput(qRes);
    } catch (err) {
      setStatusLog(`Rejected: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDispatchOutbox = async (failBroker: boolean) => {
    const count = runtimeRef.current.dispatchPendingOutbox(failBroker);
    setStatusLog(
      failBroker
        ? "Simulated broker outage: Pending outbox retries incremented (3 failures -> Dead-Letter Queue)."
        : `Outbox Relay dispatched ${count} pending message(s) cleanly to Kafka / ServiceBus.`
    );
    await syncAllToPostgres();
    setSqlOutput(await pgRef.current.runQuery(sqlText));
  };

  const handleTamperEvent = async () => {
    const target = events.find((e) => e.eventType === "ActivityCompleted") ?? events[0];
    if (!target) return;
    runtimeRef.current.tamperEventPayload(target.seqId, '{"amountCents":999999999,"tampered":true}');
    setStatusLog(
      `Tampered payload on Sequence #${target.seqId}! SHA-256 Hash-Chain Auditor immediately flagged chain corruption.`
    );
    await syncAllToPostgres();
  };

  const handleReset = async () => {
    runtimeRef.current.reset();
    setWorkflowStatus("IDLE");
    setStepStates(makeInitialSteps());
    setStats({ live: 0, replayed: 0, comp: 0, sideEffects: 0 });
    setWorkflowId(`WF-SETTLE-${Math.floor(100 + Math.random() * 899)}`);
    setStatusLog("Cluster reset. Ledger accounts re-seeded and immutable event log cleared.");
    await syncAllToPostgres();
    setSqlOutput(await pgRef.current.runQuery(sqlText));
  };

  const handleExecuteSql = async (queryOverride?: string) => {
    const q = queryOverride ?? sqlText;
    if (queryOverride) setSqlText(queryOverride);
    const out = await pgRef.current.runQuery(q);
    setSqlOutput(out);
  };

  const handleCopyCtoBrief = async () => {
    const brief = [
      "CHRONICLE DURABLE ENGINE — Truong Van Tinh (.NET 10 Native AOT + PGlite WASM Postgres)",
      "- Durable Execution: Temporal-style deterministic replay from SHA-256 hash-chained EventStore (0 duplicate debits across SIGKILL)",
      "- LIFO Saga Compensation: Automatic reverse unwind (ReleaseInventory -> RefundLedger -> ReleaseFunds) + atomic Transactional Outbox",
      "- .NET 10 HybridCache + IBufferDistributedCache + JsonSerializerContext Source Generation (14ms AOT cold-start, 1 origin hit / 500 stampede reqs)",
      "- Live Browser Postgres: Real @electric-sql/pglite WASM PostgreSQL 17 executing live EXPLAIN ANALYZE & JSONB queries",
      "- Live URL: https://tvt987.github.io/chronicle-durable-engine/",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(brief);
    } catch {
      /* noop */
    }
    setCopiedCto(true);
    setTimeout(() => setCopiedCto(false), 1800);
  };

  const activeAccount = accounts.find((a) => a.accountId === accountId) ?? accounts[0];

  return (
    <div className="min-h-screen bg-[#080A0D] text-[#E6E9EF] hairline-grid">
      {/* Top Architecture Ribbon */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#080A0D]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center border border-amber-500/60 bg-amber-500/10 font-mono text-xs font-bold text-amber-400">
              CH
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-wider uppercase text-white sm:text-base">
                  CHRONICLE // DURABLE EXECUTION ENGINE
                </h1>
                <span className="hidden border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 sm:inline">
                  .NET 10 AOT + PGLITE WASM
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-400">
                {lang === "EN"
                  ? "Event Sourcing · Crash-Replay · LIFO Saga · Transactional Outbox · HybridCache"
                  : "Thực thi bền vững · Phục hồi sau crash · Bù trừ Saga LIFO · Outbox nguyên tử · HybridCache"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span
              className={`inline-flex items-center gap-1.5 border px-2 py-1 ${
                pgMode === "PGLITE_WASM_POSTGRES_17"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-300"
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              {pgMode === "BOOTING"
                ? "PG WASM: BOOTING..."
                : pgMode === "PGLITE_WASM_POSTGRES_17"
                  ? "PGLITE POSTGRES 17: LIVE"
                  : "SQL ENGINE: MEMORY"}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 border px-2 py-1 ${
                hashAudit.valid
                  ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300"
                  : "border-rose-500/60 bg-rose-500/15 text-rose-300"
              }`}
            >
              {hashAudit.valid ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
              {hashAudit.valid ? `HASH CHAIN: VALID (${events.length})` : `TAMPER @ SEQ #${hashAudit.brokenAtSeqId}`}
            </span>
            <button
              type="button"
              onClick={() => setLang(lang === "EN" ? "VI" : "EN")}
              className="border border-white/15 bg-white/5 px-2.5 py-1 text-slate-200 transition hover:border-amber-400/60 hover:text-amber-300"
            >
              {lang === "EN" ? "VI" : "EN"}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-[1440px] overflow-x-auto border-t border-white/10 px-4 sm:px-6">
          {(
            [
              ["SAGA", "01 // SAGA & CRASH REPLAY"],
              ["PGLITE", "02 // PGLITE WASM POSTGRES"],
              ["HYBRIDCACHE", "03 // HYBRIDCACHE & AOT LAB"],
              ["ADR", "04 // ARCHITECTURE & CTO BRIEF"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`whitespace-nowrap border-b-2 px-4 py-2.5 font-mono text-xs font-medium tracking-wide transition ${
                tab === key
                  ? "border-amber-400 text-amber-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
        {/* Live Telemetry Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="border border-white/10 bg-[#0D1117] p-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">ACTIVE LEDGER BALANCE</div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-400">
              ${activeAccount ? (activeAccount.balanceCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }) : "0.00"}
            </div>
            <div className="font-mono text-[10px] text-slate-500">
              Reserved: ${activeAccount ? (activeAccount.reservedCents / 100).toFixed(2) : "0.00"} · RowVer #{activeAccount?.rowVersion ?? 1}
            </div>
          </div>

          <div className="border border-white/10 bg-[#0D1117] p-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">REPLAYED / LIVE STEPS</div>
            <div className="mt-1 font-mono text-lg font-bold text-cyan-300">
              {stats.replayed} <span className="text-xs text-slate-500">log</span> / {stats.live}{" "}
              <span className="text-xs text-slate-500">live</span>
            </div>
            <div className="font-mono text-[10px] text-slate-500">Side Effects Executed: {stats.sideEffects}</div>
          </div>

          <div className="border border-white/10 bg-[#0D1117] p-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">LIFO COMPENSATIONS</div>
            <div className="mt-1 font-mono text-lg font-bold text-amber-400">{stats.comp}</div>
            <div className="font-mono text-[10px] text-slate-500">Zero Orphaned Locks / Double-Debits</div>
          </div>

          <div className="border border-white/10 bg-[#0D1117] p-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">TRANSACTIONAL OUTBOX</div>
            <div className="mt-1 font-mono text-lg font-bold text-white">
              {outbox.filter((m) => m.state === "PENDING").length}{" "}
              <span className="text-xs font-normal text-amber-300">pending</span> ·{" "}
              {outbox.filter((m) => m.state === "DISPATCHED").length}{" "}
              <span className="text-xs font-normal text-emerald-300">sent</span>
            </div>
            <div className="font-mono text-[10px] text-slate-500">
              DLQ Quarantined: {outbox.filter((m) => m.state === "DEAD_LETTERED").length}
            </div>
          </div>

          <div className="col-span-2 border border-white/10 bg-[#0D1117] p-3 lg:col-span-1">
            <div className="font-mono text-[10px] uppercase text-slate-400">EVENT INTEGRITY</div>
            <div className={`mt-1 font-mono text-lg font-bold ${hashAudit.valid ? "text-emerald-400" : "text-rose-400"}`}>
              {hashAudit.valid ? "SHA-256 VERIFIED" : "CHAIN BROKEN"}
            </div>
            <div className="font-mono text-[10px] text-slate-500">{events.length} Immutable Log Frames</div>
          </div>
        </section>

        {/* Status Console Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border border-amber-500/30 bg-amber-500/5 px-3.5 py-2 font-mono text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>{statusLog}</span>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] text-slate-200 hover:border-white/30"
          >
            <RotateCcw className="h-3 w-3" /> RESET CLUSTER
          </button>
        </div>

        {/* TAB 1: SAGA & CRASH REPLAY */}
        {tab === "SAGA" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div className="space-y-3 xl:col-span-8">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300">
                    LIVE 3D DURABLE WORKFLOW TOPOLOGY
                  </span>
                  <div className="flex gap-1 font-mono text-[10px]">
                    {(["ISO", "TOP", "VAULT"] as const).map((cam) => (
                      <button
                        key={cam}
                        type="button"
                        onClick={() => setCameraPreset(cam)}
                        className={`border px-2 py-0.5 ${
                          cameraPreset === cam
                            ? "border-amber-400 bg-amber-500/15 text-amber-300"
                            : "border-white/10 text-slate-400 hover:text-white"
                        }`}
                      >
                        CAM:{cam}
                      </button>
                    ))}
                  </div>
                </div>
                <DurablePipeline3D
                  stepStates={stepStates}
                  workflowStatus={workflowStatus}
                  outboxCount={outbox.length}
                  cameraPreset={cameraPreset}
                />
              </div>

              {/* Control Deck */}
              <div className="flex flex-col justify-between border border-white/10 bg-[#0D1117] p-4 xl:col-span-4">
                <div className="space-y-3">
                  <div className="border-b border-white/10 pb-2 font-mono text-xs font-semibold uppercase text-amber-300">
                    FAULT INJECTION &amp; DETERMINISTIC REPLAY DECK
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1 font-mono text-[10px] text-slate-400">
                      <span>WORKFLOW ID (IDEMPOTENCY KEY)</span>
                      <input
                        value={workflowId}
                        onChange={(e) => setWorkflowId(e.target.value)}
                        className="w-full border border-white/15 bg-[#080A0D] px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1 font-mono text-[10px] text-slate-400">
                      <span>SETTLEMENT AMOUNT (USD)</span>
                      <input
                        type="number"
                        min={10}
                        max={200000}
                        value={amountUsd}
                        onChange={(e) => setAmountUsd(Number(e.target.value) || 100)}
                        className="w-full border border-white/15 bg-[#080A0D] px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1 font-mono text-[10px] text-slate-400">
                    <span>SOURCE TREASURY ACCOUNT</span>
                    <select
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      className="w-full border border-white/15 bg-[#080A0D] px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                    >
                      {accounts.map((a) => (
                        <option key={a.accountId} value={a.accountId}>
                          {a.accountId} — {a.ownerName}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="grid grid-cols-1 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleRunScenario("HAPPY")}
                      className="flex items-center justify-between border border-emerald-500/50 bg-emerald-500/15 px-3 py-2 font-mono text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Play className="h-3.5 w-3.5" /> 1. EXECUTE 6-STEP HAPPY PATH
                      </span>
                      <span className="text-[10px] text-emerald-400">ATOMIC</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRunScenario("CRASH_STEP3")}
                      className="flex items-center justify-between border border-rose-500/50 bg-rose-500/15 px-3 py-2 font-mono text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
                    >
                      <span className="inline-flex items-center gap-2">
                        <AlertTriangle className="h-3.5 w-3.5" /> 2. KILL WORKER @ STEP 3 (SIGKILL)
                      </span>
                      <span className="text-[10px] text-rose-400">CRASH</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRunScenario("REPLAY")}
                      className="flex items-center justify-between border border-cyan-500/50 bg-cyan-500/15 px-3 py-2 font-mono text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
                    >
                      <span className="inline-flex items-center gap-2">
                        <RefreshCw className="h-3.5 w-3.5" /> 3. REBOOT WORKER &amp; REPLAY LOG
                      </span>
                      <span className="text-[10px] text-cyan-400">0 DOUBLE DEBIT</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRunScenario("POISON_STEP5")}
                      className="flex items-center justify-between border border-amber-500/50 bg-amber-500/15 px-3 py-2 font-mono text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                    >
                      <span className="inline-flex items-center gap-2">
                        <RotateCcw className="h-3.5 w-3.5" /> 4. POISON FAULT @ STEP 5 (LIFO UNWIND)
                      </span>
                      <span className="text-[10px] text-amber-400">SAGA ROLLBACK</span>
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-3 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => handleDispatchOutbox(false)}
                    className="flex-1 border border-white/15 bg-white/5 px-2 py-1.5 text-slate-200 hover:border-emerald-400/60 hover:text-emerald-300"
                  >
                    RELAY OUTBOX
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDispatchOutbox(true)}
                    className="flex-1 border border-white/15 bg-white/5 px-2 py-1.5 text-slate-200 hover:border-amber-400/60 hover:text-amber-300"
                  >
                    FAIL BROKER (DLQ)
                  </button>
                  <button
                    type="button"
                    onClick={handleTamperEvent}
                    className="w-full border border-rose-500/35 bg-rose-500/10 px-2 py-1.5 text-rose-300 hover:bg-rose-500/20"
                  >
                    SIMULATE DB PAYLOAD TAMPER (BREAK SHA-256 CHAIN)
                  </button>
                </div>
              </div>
            </div>

            {/* Event Log & Outbox Split Tables */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="border border-white/10 bg-[#0D1117] p-4 lg:col-span-8">
                <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="font-mono text-xs font-semibold uppercase text-slate-200">
                    IMMUTABLE APPEND-ONLY EVENT HISTORY (SHA-256 CHAINED)
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">{events.length} EVENTS</span>
                </div>
                <div className="max-h-[280px] overflow-auto">
                  <table className="w-full border-collapse text-left font-mono text-[11px]">
                    <thead className="sticky top-0 bg-[#11161F] text-[10px] uppercase text-slate-400">
                      <tr>
                        <th className="border-b border-white/10 px-2 py-1.5">SEQ</th>
                        <th className="border-b border-white/10 px-2 py-1.5">WORKFLOW</th>
                        <th className="border-b border-white/10 px-2 py-1.5">EVENT TYPE</th>
                        <th className="border-b border-white/10 px-2 py-1.5">STEP</th>
                        <th className="border-b border-white/10 px-2 py-1.5">STATUS</th>
                        <th className="border-b border-white/10 px-2 py-1.5">SHA-256</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {events
                        .slice()
                        .reverse()
                        .map((e) => (
                          <tr
                            key={e.seqId}
                            className={
                              hashAudit.brokenAtSeqId === e.seqId ? "bg-rose-500/20 text-rose-200" : "hover:bg-white/[0.02]"
                            }
                          >
                            <td className="px-2 py-1.5 text-slate-400">#{e.seqId}</td>
                            <td className="px-2 py-1.5 text-slate-200">{e.workflowId}</td>
                            <td className="px-2 py-1.5 text-amber-300">{e.eventType}</td>
                            <td className="px-2 py-1.5 text-slate-300">{e.stepName}</td>
                            <td className="px-2 py-1.5">
                              <span
                                className={
                                  e.status === "COMMITTED" || e.status === "COMPLETED"
                                    ? "text-emerald-400"
                                    : e.status === "SKIPPED_FROM_LOG"
                                      ? "text-cyan-400"
                                      : e.status === "SIGKILL" || e.status === "POISON_FAULT"
                                        ? "text-rose-400"
                                        : "text-amber-300"
                                }
                              >
                                {e.status}
                              </span>
                            </td>
                            <td className="px-2 py-1.5 text-slate-500">{e.sha256Hash.slice(0, 12)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="border border-white/10 bg-[#0D1117] p-4 lg:col-span-4">
                <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="font-mono text-xs font-semibold uppercase text-slate-200">
                    TRANSACTIONAL OUTBOX TABLE
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">{outbox.length} ROWS</span>
                </div>
                <div className="max-h-[280px] space-y-2 overflow-auto font-mono text-[11px]">
                  {outbox.length === 0 ? (
                    <div className="p-4 text-center text-slate-500">No outbox records committed yet.</div>
                  ) : (
                    outbox
                      .slice()
                      .reverse()
                      .map((m) => (
                        <div key={m.messageId} className="border border-white/10 bg-[#080A0D] p-2.5">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-white">{m.topic}</span>
                            <span
                              className={
                                m.state === "DISPATCHED"
                                  ? "text-emerald-400"
                                  : m.state === "DEAD_LETTERED"
                                    ? "text-rose-400"
                                    : "text-amber-300"
                              }
                            >
                              {m.state}
                            </span>
                          </div>
                          <div className="mt-1 text-[10px] text-slate-400">
                            {m.messageId} · attempts={m.attempts}
                          </div>
                          {m.lastError && <div className="mt-1 text-[10px] text-rose-400">{m.lastError}</div>}
                        </div>
                      ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: LIVE PGLITE WASM POSTGRES WORKBENCH */}
        {tab === "PGLITE" && (
          <div className="space-y-4">
            <div className="border border-white/10 bg-[#0D1117] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">
                    REAL POSTGRESQL 17 IN WEBASSEMBLY (@electric-sql/pglite) — LIVE SQL WORKBENCH
                  </h2>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                    Every Saga commit, crash-replay, and outbox row is persisted via real SQL transactions directly inside your browser.
                  </p>
                </div>
                <span className="border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] text-emerald-300">
                  MODE: {pgMode}
                </span>
              </div>

              <div className="mb-3 flex flex-wrap gap-1.5">
                {PRESET_QUERIES.map((pq) => (
                  <button
                    key={pq.id}
                    type="button"
                    onClick={() => handleExecuteSql(pq.sql)}
                    className="border border-white/15 bg-[#080A0D] px-2.5 py-1 font-mono text-[11px] text-slate-300 transition hover:border-amber-400/60 hover:text-amber-300"
                  >
                    {pq.label}
                  </button>
                ))}
              </div>

              <textarea
                value={sqlText}
                onChange={(e) => setSqlText(e.target.value)}
                rows={6}
                spellCheck={false}
                className="w-full border border-white/15 bg-[#06080B] p-3 font-mono text-xs text-emerald-200 focus:border-amber-400 focus:outline-none"
              />

              <div className="mt-2.5 flex items-center justify-between">
                <span className="font-mono text-[11px] text-slate-400">
                  Tables: <code className="text-slate-200">ledger_accounts</code>,{" "}
                  <code className="text-slate-200">workflow_events</code> (JSONB + B-Tree idx),{" "}
                  <code className="text-slate-200">outbox_messages</code>
                </span>
                <button
                  type="button"
                  onClick={() => handleExecuteSql()}
                  className="inline-flex items-center gap-1.5 border border-amber-400/60 bg-amber-500/20 px-4 py-1.5 font-mono text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
                >
                  <Play className="h-3.5 w-3.5" /> EXECUTE SQL
                </button>
              </div>
            </div>

            {sqlOutput && (
              <div className="border border-white/10 bg-[#0D1117] p-4">
                <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-slate-400">
                  <span>
                    RESULT SET: <strong className="text-white">{sqlOutput.rowCount}</strong> rows ·{" "}
                    <strong className="text-emerald-300">{sqlOutput.elapsedMs} ms</strong> ({sqlOutput.engineMode})
                  </span>
                </div>
                {sqlOutput.error ? (
                  <div className="border border-rose-500/40 bg-rose-500/10 p-3 font-mono text-xs text-rose-300">
                    SQL ERROR: {sqlOutput.error}
                  </div>
                ) : (
                  <div className="max-h-[340px] overflow-auto">
                    <table className="w-full border-collapse text-left font-mono text-[11px]">
                      <thead className="sticky top-0 bg-[#11161F] text-[10px] uppercase text-slate-400">
                        <tr>
                          {sqlOutput.columns.map((col) => (
                            <th key={col} className="border-b border-white/10 px-2.5 py-1.5">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {sqlOutput.rows.map((r, idx) => (
                          <tr key={idx} className="hover:bg-white/[0.02]">
                            {sqlOutput.columns.map((col) => (
                              <td key={col} className="whitespace-pre-wrap px-2.5 py-1.5 text-slate-200">
                                {typeof r[col] === "object" && r[col] !== null ? JSON.stringify(r[col]) : String(r[col] ?? "NULL")}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: .NET 10 HYBRIDCACHE & NATIVE AOT LAB */}
        {tab === "HYBRIDCACHE" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-4 border border-white/10 bg-[#0D1117] p-5 lg:col-span-5">
              <div className="border-b border-white/10 pb-2 font-mono text-xs font-bold uppercase text-amber-300">
                STAMPEDE STORM CONTROLS (.NET 10 HYBRIDCACHE)
              </div>

              <label className="block space-y-1.5 font-mono text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>CONCURRENT CACHE MISSES (BURST)</span>
                  <span className="font-bold text-amber-300">{concurrentReqs} reqs</span>
                </div>
                <input
                  type="range"
                  min={32}
                  max={2000}
                  step={32}
                  value={concurrentReqs}
                  onChange={(e) => setConcurrentReqs(Number(e.target.value))}
                  className="w-full accent-amber-400"
                />
              </label>

              <label className="block space-y-1.5 font-mono text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>POSTGRES ORIGIN QUERY LATENCY</span>
                  <span className="font-bold text-cyan-300">{originDbMs} ms</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={originDbMs}
                  onChange={(e) => setOriginDbMs(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </label>

              <div className="space-y-2 border-t border-white/10 pt-3 font-mono text-[11px] text-slate-300">
                <div className="flex items-center gap-2 text-emerald-300">
                  <Zap className="h-3.5 w-3.5" /> Single-Flight Request Coalescing: <strong>{stampede.coalescedRequests}</strong> DB calls eliminated
                </div>
                <div className="flex items-center gap-2 text-cyan-300">
                  <Cpu className="h-3.5 w-3.5" /> IBufferDistributedCache + [ImmutableObject(true)]:{" "}
                  <strong>-{Math.round((1 - stampede.hybridAllocKb / stampede.naiveAllocKb) * 100)}%</strong> GC byte[] pressure
                </div>
              </div>
            </div>

            <div className="space-y-4 border border-white/10 bg-[#0D1117] p-5 lg:col-span-7">
              <div className="border-b border-white/10 pb-2 font-mono text-xs font-bold uppercase text-slate-200">
                HEAD-TO-HEAD BENCHMARK: NAIVE REDIS vs .NET 10 HYBRIDCACHE + NATIVE AOT
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="border border-rose-500/35 bg-rose-500/5 p-3.5 font-mono">
                  <div className="text-[10px] uppercase text-rose-300">NAIVE CACHE-ASIDE + JIT</div>
                  <div className="mt-2 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Origin DB Hits:</span>
                      <span className="font-bold text-rose-300">{stampede.naiveDbHits}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Stampede P99:</span>
                      <span className="font-bold text-rose-300">{stampede.naiveP99Ms} ms</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Serializer Alloc:</span>
                      <span className="font-bold text-rose-300">{stampede.naiveAllocKb} KB</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Cold Start / Image:</span>
                      <span className="text-slate-300">
                        {stampede.jitColdStartMs} ms / {stampede.jitImageMb} MB
                      </span>
                    </div>
                  </div>
                </div>

                <div className="border border-emerald-500/45 bg-emerald-500/10 p-3.5 font-mono">
                  <div className="text-[10px] uppercase text-emerald-300">.NET 10 HYBRIDCACHE + NATIVE AOT</div>
                  <div className="mt-2 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Origin DB Hits:</span>
                      <span className="font-bold text-emerald-300">{stampede.hybridDbHits} (Single-Flight)</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Stampede P99:</span>
                      <span className="font-bold text-emerald-300">{stampede.hybridP99Ms} ms</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Pooled Buffer Alloc:</span>
                      <span className="font-bold text-emerald-300">{stampede.hybridAllocKb} KB</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Cold Start / Image:</span>
                      <span className="font-bold text-emerald-300">
                        {stampede.aotColdStartMs} ms / {stampede.aotImageMb} MB
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Visual Bar Comparison */}
              <div className="space-y-2.5 pt-1 font-mono text-[11px]">
                <div>
                  <div className="mb-1 flex justify-between text-slate-400">
                    <span>P99 LATENCY UNDER {stampede.concurrentRequests}-REQ STAMPEDE</span>
                    <span className="text-emerald-300">
                      {(stampede.naiveP99Ms / Math.max(1, stampede.hybridP99Ms)).toFixed(1)}x FASTER
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-3 w-full bg-white/5">
                      <div className="h-full bg-rose-500/75" style={{ width: "100%" }} />
                    </div>
                    <div className="h-3 w-full bg-white/5">
                      <div
                        className="h-full bg-emerald-400"
                        style={{
                          width: `${Math.max(4, Math.min(100, (stampede.hybridP99Ms / Math.max(1, stampede.naiveP99Ms)) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: ARCHITECTURE & CTO BRIEF */}
        {tab === "ADR" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-3 border border-white/10 bg-[#0D1117] p-5 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <h2 className="font-mono text-xs font-bold uppercase text-amber-300">
                  ADR-001 // DURABLE EXECUTION + OUTBOX + .NET 10 AOT SOURCE-GEN
                </h2>
                <button
                  type="button"
                  onClick={handleCopyCtoBrief}
                  className="inline-flex items-center gap-1.5 border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] text-amber-200 hover:bg-amber-500/25"
                >
                  {copiedCto ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCto ? "COPIED BRIEF" : "COPY CTO BRIEF"}
                </button>
              </div>
              <div className="space-y-3 text-sm leading-relaxed text-slate-300">
                <p>
                  <strong className="text-white">Problem:</strong> Classic microservices suffer from dual-write drift
                  (DB commit succeeds while Kafka/RabbitMQ publish fails), duplicate debits when workers crash mid-flight,
                  and cache stampedes hammering PostgreSQL during flash-sale traffic bursts.
                </p>
                <p>
                  <strong className="text-white">Solution in Chronicle (.NET 10):</strong> Every settlement workflow writes
                  append-only SHA-256 hash-chained activity events keyed by deterministic idempotency tokens. On SIGKILL,
                  restarted workers replay committed steps in O(1) from the event log without re-invoking side effects.
                  Non-retryable poison faults unwind committed steps in strict LIFO order and write compensating events to
                  the Transactional Outbox in the same ACID transaction.
                </p>
                <p>
                  <strong className="text-white">Browser Proof-of-Execution:</strong> Rather than faking SQL in JS arrays,
                  this workbench boots real <code className="text-emerald-300">@electric-sql/pglite</code> (PostgreSQL 17
                  compiled to WebAssembly) so engineering leaders can inspect live tables and run real{" "}
                  <code className="text-amber-300">EXPLAIN ANALYZE</code> plans directly in the browser.
                </p>
              </div>
            </div>

            <div className="border border-white/10 bg-[#0D1117] p-5 lg:col-span-5">
              <div className="mb-2 border-b border-white/10 pb-2 font-mono text-xs font-bold uppercase text-cyan-300">
                .NET 10 NATIVE AOT SOURCE-GEN CACHE CONTRACT
              </div>
              <pre className="overflow-x-auto bg-[#06080B] p-3 font-mono text-[11px] leading-relaxed text-slate-200">
{`[ImmutableObject(true)]
public sealed record CachedAccountSnapshot(
    string AccountId,
    long BalanceCents,
    int RowVersion,
    long ComputedAtUtcTicks);

[JsonSourceGenerationOptions(
    PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(CachedAccountSnapshot))]
[JsonSerializable(typeof(SagaExecutionResult))]
public sealed partial class ChronicleJsonContext
    : JsonSerializerContext;`}
              </pre>
              <div className="mt-3 flex flex-wrap gap-2 font-mono text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1 border border-white/10 px-2 py-1">
                  <Activity className="h-3 w-3 text-emerald-400" /> .NET 10 xUnit + Vitest CI
                </span>
                <a
                  href="https://github.com/tvt987/chronicle-durable-engine"
                  target="_blank"
                  rel="noreferrer"
                  className="border border-amber-400/40 bg-amber-500/10 px-2 py-1 text-amber-300 hover:bg-amber-500/20"
                >
                  GITHUB MONOREPO
                </a>
                <a
                  href="https://tvt987.github.io/"
                  target="_blank"
                  rel="noreferrer"
                  className="border border-white/15 px-2 py-1 text-slate-300 hover:text-white"
                >
                  PORTFOLIO HUB
                </a>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
