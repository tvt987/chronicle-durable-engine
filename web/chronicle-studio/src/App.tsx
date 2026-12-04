import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { Stage3DSkeleton, TabPanelSkeleton } from "./components/SkeletonLoaders";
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
import {
  DurableTimerRuntime,
  FencingTokenRuntime,
  buildSignedAuditDossier,
  type FencingGuardResult,
  type MisfirePolicy,
  type TimerScheduleReplayResult,
} from "./engines/timersFencingEngine";
import { TRANSLATIONS, type Lang } from "./i18n/translations";

const DurablePipeline3D = lazy(() => import("./components/DurablePipeline3D"));
const PgliteWorkbenchTab = lazy(() => import("./components/tabs/PgliteWorkbenchTab"));
const HybridCacheLabTab = lazy(() => import("./components/tabs/HybridCacheLabTab"));
const ArchitectureAdrTab = lazy(() => import("./components/tabs/ArchitectureAdrTab"));
const TimersFencingTab = lazy(() => import("./components/tabs/TimersFencingTab"));

type ActiveTab = "SAGA" | "PGLITE" | "HYBRIDCACHE" | "ADR" | "TIMERS_FENCING";

const BASE_TIMER_UNIX = 1764806400; // 2025-12-04T00:00:00Z
const PARTITION_KEY = "LEDGER-SHARD-APAC-01";

function makeInitialSteps(): Record<string, StepVisualState> {
  const m: Record<string, StepVisualState> = {};
  for (const s of SAGA_STEPS) m[s] = "pending";
  return m;
}

export default function App() {
  const runtimeRef = useRef(new ChronicleRuntime());
  const pgRef = useRef(new ChroniclePostgresBridge());
  const timerRef = useRef(new DurableTimerRuntime());
  const fencingRef = useRef(new FencingTokenRuntime());
  const fencingClockRef = useRef(1_764_806_400_000);

  const [tab, setTab] = useState<ActiveTab>("SAGA");
  const [lang, setLang] = useState<Lang>("EN");
  const [cameraPreset, setCameraPreset] = useState<"ISO" | "TOP" | "VAULT">("ISO");
  const [stagePaused, setStagePaused] = useState(false);
  const [cameraResetTick, setCameraResetTick] = useState(0);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const [workflowId, setWorkflowId] = useState("WF-SETTLE-2026-01");
  const [accountId, setAccountId] = useState("ACC-CONCUNG-01");
  const [amountUsd, setAmountUsd] = useState(4500);
  const [workflowStatus, setWorkflowStatus] = useState<WorkflowStatus>("IDLE");
  const [stepStates, setStepStates] = useState<Record<string, StepVisualState>>(makeInitialSteps);
  const [stats, setStats] = useState({ live: 0, replayed: 0, comp: 0, sideEffects: 0 });
  const [accounts, setAccounts] = useState<LedgerAccount[]>(() => runtimeRef.current.getAccounts());
  const [events, setEvents] = useState<WorkflowEventRecord[]>([]);
  const [outbox, setOutbox] = useState<OutboxRecord[]>([]);
  const [statusLog, setStatusLog] = useState<string>(TRANSLATIONS.EN.console.bootStatus);

  // PGlite Real WASM Postgres state
  const [pgMode, setPgMode] = useState<"BOOTING" | "PGLITE_WASM_POSTGRES_17" | "FALLBACK_MEMORY">("BOOTING");
  const [sqlText, setSqlText] = useState(PRESET_QUERIES[0].sql);
  const [sqlOutput, setSqlOutput] = useState<SqlQueryOutput | null>(null);

  // HybridCache Stampede Lab state
  const [concurrentReqs, setConcurrentReqs] = useState(500);
  const [originDbMs, setOriginDbMs] = useState(28);
  const [copiedCto, setCopiedCto] = useState(false);
  const [exportedAudit, setExportedAudit] = useState(false);

  // Tab 05: Durable Timers & Fencing Guard state
  const [cronExpr, setCronExpr] = useState("*/5 * * * *");
  const [misfirePolicy, setMisfirePolicy] = useState<MisfirePolicy>("FIRE_ONCE");
  const [outageMinutes, setOutageMinutes] = useState(25);
  const [simulateSigkill, setSimulateSigkill] = useState(true);
  const [timerRunSeq, setTimerRunSeq] = useState(1);
  const [timerResult, setTimerResult] = useState<TimerScheduleReplayResult | null>(null);
  const [timerError, setTimerError] = useState<string | null>(null);
  const [fencingResult, setFencingResult] = useState<FencingGuardResult | null>(null);

  const t = TRANSLATIONS[lang];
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
    await pgRef.current.syncState(
      accs,
      evts,
      ob,
      timerRef.current.getCheckpoints(),
      fencingRef.current.getAllTimelineEntries()
    );
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const mode = await pgRef.current.init();
      if (!active) return;
      setPgMode(mode);

      // Seed initial crash -> replay Saga trace + Timer Wheel + Fencing Split-Brain proof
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

      const bootTimer = timerRef.current.scheduleAndReplay({
        workflowId: "WF-TIMER-BOOT",
        timerId: "CRON-SETTLE-1",
        cronExpression: "*/5 * * * *",
        misfirePolicy: "FIRE_ONCE",
        scheduledAtUnixSeconds: BASE_TIMER_UNIX,
        sleepDurationSeconds: 300,
        outageDurationSeconds: 1200,
        currentTimeUnixSeconds: BASE_TIMER_UNIX + 1500,
        simulateSigkillDuringSleep: true,
      });

      const bootFencing = fencingRef.current.execute({
        partitionKey: PARTITION_KEY,
        workerId: "worker-us-east-1b",
        region: "us-east-1",
        action: "SIMULATE_SPLIT_BRAIN",
        amountCents: 450_000,
        leaseTtlMs: 10_000,
        nowUnixMs: fencingClockRef.current,
        zombieWorkerId: "worker-ap-southeast-1a",
        zombieRegion: "ap-southeast-1",
      });
      fencingClockRef.current += 20_000;

      if (!active) return;
      setWorkflowStatus(recovered.finalStatus);
      setStepStates(recovered.stepStates);
      setStats({
        live: recovered.stepsExecutedLive,
        replayed: recovered.stepsReplayedFromLog,
        comp: recovered.compensationsExecuted,
        sideEffects: recovered.sideEffectCount,
      });
      setTimerResult(bootTimer);
      setFencingResult(bootFencing);
      setStatusLog(TRANSLATIONS.EN.console.bootStatus);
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
          lang === "VI"
            ? `Đã tiêm SIGKILL tại Bước 3 (DebitLedger) cho ${res.workflowId}. Bấm "KHỞI ĐỘNG LẠI & REPLAY" cùng mã Workflow ID để xem phục hồi không trừ kép.`
            : `SIGKILL injected at Step 3 (DebitLedger) for ${res.workflowId}. Click "REBOOT WORKER & REPLAY LOG" with the SAME Workflow ID for deterministic recovery.`
        );
      } else if (mode === "REPLAY") {
        setStatusLog(
          lang === "VI"
            ? `Replay xác định thành công cho ${res.workflowId}: phát lại ${res.stepsReplayedFromLog} bước từ log, chạy mới ${res.stepsExecutedLive} bước, tổng side-effects = ${res.sideEffectCount} (0 trừ tiền kép).`
            : `Deterministic Replay succeeded for ${res.workflowId}: replayed ${res.stepsReplayedFromLog} steps from log, executed ${res.stepsExecutedLive} remaining steps, total side effects = ${res.sideEffectCount} (0 double debits).`
        );
      } else if (mode === "POISON_STEP5") {
        setStatusLog(
          lang === "VI"
            ? `Lỗi độc tại Bước 5 kích hoạt bù trừ Saga LIFO (${res.compensationsExecuted} bước hoàn tác: ReleaseInventory -> RefundLedger -> ReleaseFunds). Đã khôi phục chính xác số dư.`
            : `Poison fault at Step 5 triggered LIFO Saga Compensation (${res.compensationsExecuted} rollbacks: ReleaseInventory -> RefundLedger -> ReleaseFunds). Exact balance restored.`
        );
      } else {
        setStatusLog(
          lang === "VI"
            ? `Workflow ${res.workflowId} hoàn tất nguyên tử 6 bước cùng bản ghi Transactional Outbox ở trạng thái Pending.`
            : `Workflow ${res.workflowId} completed all 6 steps atomically with Pending Transactional Outbox message written in the same commit.`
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
        ? lang === "VI"
          ? "Giả lập sự cố broker: đã tăng số lần thử lại outbox (3 lần lỗi -> cách ly Dead-Letter Queue)."
          : "Simulated broker outage: Pending outbox retries incremented (3 failures -> Dead-Letter Queue)."
        : lang === "VI"
          ? `Outbox Relay đã phát thành công ${count} bản ghi sang Kafka / ServiceBus.`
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
      lang === "VI"
        ? `Đã sửa lén payload tại Sequence #${target.seqId}! Bộ kiểm toán SHA-256 lập tức phát hiện chuỗi bị phá vỡ.`
        : `Tampered payload on Sequence #${target.seqId}! SHA-256 Hash-Chain Auditor immediately flagged chain corruption.`
    );
    await syncAllToPostgres();
  };

  const handleReset = async () => {
    runtimeRef.current.reset();
    timerRef.current.reset();
    fencingRef.current.reset();
    setWorkflowStatus("IDLE");
    setStepStates(makeInitialSteps());
    setStats({ live: 0, replayed: 0, comp: 0, sideEffects: 0 });
    setTimerResult(null);
    setFencingResult(null);
    setWorkflowId(`WF-SETTLE-${Math.floor(100 + Math.random() * 899)}`);
    setStatusLog(t.console.resetStatus);
    await syncAllToPostgres();
    setSqlOutput(await pgRef.current.runQuery(sqlText));
  };

  const handleExecuteSql = async (queryOverride?: string) => {
    const q = queryOverride ?? sqlText;
    if (queryOverride) setSqlText(queryOverride);
    const out = await pgRef.current.runQuery(q);
    setSqlOutput(out);
  };

  const handleRunTimerReplay = async (freshWindow: boolean) => {
    setTimerError(null);
    const seq = freshWindow ? timerRunSeq + 1 : timerRunSeq;
    if (freshWindow) setTimerRunSeq(seq);
    try {
      const res = timerRef.current.scheduleAndReplay({
        workflowId: "WF-TIMER-LAB",
        timerId: `CRON-WHEEL-${seq}`,
        cronExpression: cronExpr,
        misfirePolicy,
        scheduledAtUnixSeconds: BASE_TIMER_UNIX,
        sleepDurationSeconds: 300,
        outageDurationSeconds: outageMinutes * 60,
        currentTimeUnixSeconds: BASE_TIMER_UNIX + outageMinutes * 60,
        simulateSigkillDuringSleep: simulateSigkill,
      });
      setTimerResult(res);
      setStatusLog(
        `Timer Wheel [${res.misfirePolicy}] evaluated ${res.dueOccurrencesCount} due slot(s): fired=${res.firedCount}, skipped=${res.skippedCount}, duplicatesPrevented=${res.duplicateFiresPrevented}.`
      );
      await syncAllToPostgres();
    } catch (err) {
      setTimerError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAcquireApac = async () => {
    fencingClockRef.current += 12_000;
    const res = fencingRef.current.execute({
      partitionKey: PARTITION_KEY,
      workerId: "worker-ap-southeast-1a",
      region: "ap-southeast-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: fencingClockRef.current,
    });
    setFencingResult(res);
    setStatusLog(res.message);
    await syncAllToPostgres();
  };

  const handleFailoverUsEast = async () => {
    fencingClockRef.current += 15_000;
    const res = fencingRef.current.execute({
      partitionKey: PARTITION_KEY,
      workerId: "worker-us-east-1b",
      region: "us-east-1",
      action: "ACQUIRE_LEASE",
      leaseTtlMs: 10_000,
      nowUnixMs: fencingClockRef.current,
    });
    setFencingResult(res);
    setStatusLog(res.message);
    await syncAllToPostgres();
  };

  const handleFireZombieAttack = async () => {
    fencingClockRef.current += 20_000;
    const res = fencingRef.current.execute({
      partitionKey: PARTITION_KEY,
      workerId: "worker-us-east-1b",
      region: "us-east-1",
      action: "SIMULATE_SPLIT_BRAIN",
      amountCents: Math.max(100, Math.round(amountUsd * 100)),
      leaseTtlMs: 10_000,
      nowUnixMs: fencingClockRef.current,
      zombieWorkerId: "worker-ap-southeast-1a",
      zombieRegion: "ap-southeast-1",
    });
    setFencingResult(res);
    setStatusLog(`[HTTP ${res.httpStatus} ${res.errorCode ?? ""}] ${res.message}`);
    await syncAllToPostgres();
  };

  const handleValidLeaderCommit = async () => {
    const activeEpoch = fencingResult?.currentEpoch ?? 0;
    if (activeEpoch === 0) {
      await handleAcquireApac();
      return;
    }
    fencingClockRef.current += 100;
    const res = fencingRef.current.execute({
      partitionKey: PARTITION_KEY,
      workerId: fencingResult?.activeLeaderWorkerId ?? "worker-us-east-1b",
      region: fencingResult?.activeLeaderRegion ?? "us-east-1",
      action: "COMMIT_LEDGER",
      fencingToken: activeEpoch,
      amountCents: Math.max(100, Math.round(amountUsd * 100)),
      leaseTtlMs: 10_000,
      nowUnixMs: fencingClockRef.current,
    });
    setFencingResult(res);
    setStatusLog(`[HTTP ${res.httpStatus}] ${res.message}`);
    await syncAllToPostgres();
  };

  const handleResetFencing = async () => {
    fencingRef.current.reset();
    fencingClockRef.current = 1_764_806_400_000;
    setFencingResult(null);
    setStatusLog(`Partition ${PARTITION_KEY} fencing epoch state cleared.`);
    await syncAllToPostgres();
  };

  const handleExportAuditJson = () => {
    const dossier = buildSignedAuditDossier({
      pgEngineMode: pgMode,
      accounts,
      events,
      outbox,
      timerReplay: timerResult,
      fencingGuard: fencingResult,
    });
    const json = JSON.stringify(dossier, null, 2);
    try {
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `chronicle-v3-audit-${dossier.dossierSha256.slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      /* noop in non-DOM test runtimes */
    }
    setExportedAudit(true);
    setStatusLog(`Exported signed JSON Audit Dossier (SHA-256: ${dossier.dossierSha256.slice(0, 16)}...).`);
    setTimeout(() => setExportedAudit(false), 2400);
  };

  const handleCopyCtoBrief = async () => {
    const brief = [
      "CHRONICLE DURABLE ENGINE v3.0 — Truong Van Tinh (.NET 10 Native AOT + PGlite PG17 WASM)",
      "- Durable Execution: Temporal-style deterministic replay from SHA-256 hash-chained EventStore (0 duplicate debits across SIGKILL)",
      "- LIFO Saga Compensation: Automatic reverse unwind (ReleaseInventory -> RefundLedger -> ReleaseFunds) + atomic Transactional Outbox",
      "- Durable Timer Wheel & Cron Misfire Engine: O(1) 64-slot wheel with SKIP / FIRE_ONCE / CATCH_UP policies & SIGKILL sleep checkpoints",
      "- Cross-Region Active-Active Fencing Guard: Monotonic epoch tokens rejecting stale zombie commits with HTTP 409 STALE_FENCING_TOKEN",
      "- .NET 10 HybridCache + Native AOT RequestDelegateGenerator + Live @electric-sql/pglite PostgreSQL 17 WASM",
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

  useEffect(() => {
    const TAB_ORDER: readonly ActiveTab[] = ["SAGA", "PGLITE", "HYBRIDCACHE", "ADR", "TIMERS_FENCING"];
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key >= "1" && e.key <= "5") {
        const nextTab = TAB_ORDER[Number(e.key) - 1];
        if (nextTab) setTab(nextTab);
      } else if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        setStagePaused((p) => !p);
      } else if (e.key === "r" || e.key === "R") {
        setCameraPreset("ISO");
        setCameraResetTick((c) => c + 1);
      } else if (e.key === "l" || e.key === "L") {
        setLang((prev) => (prev === "EN" ? "VI" : "EN"));
      } else if (e.key === "?") {
        setShowShortcuts((s) => !s);
      } else if (e.key === "Escape") {
        setShowShortcuts(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="min-h-screen bg-[#080A0D] text-[#E6E9EF] hairline-grid">
      {/* Top Architecture Ribbon */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#080A0D]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center border border-amber-500/60 bg-amber-500/10 font-mono text-xs font-bold text-amber-400">
              CH
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm font-bold tracking-wider uppercase text-white sm:text-base">
                  {t.brandTitle}
                </h1>
                <span className="hidden border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 md:inline">
                  {t.brandBadge}
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-400">{t.brandSubtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span
              data-testid="pglite-badge"
              className={`inline-flex items-center gap-1.5 border px-2 py-1 ${
                pgMode === "PGLITE_WASM_POSTGRES_17"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-300"
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              {pgMode === "BOOTING"
                ? t.pgBooting
                : pgMode === "PGLITE_WASM_POSTGRES_17"
                  ? t.pgLive
                  : t.pgMemory}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 border px-2 py-1 ${
                hashAudit.valid
                  ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300"
                  : "border-rose-500/60 bg-rose-500/15 text-rose-300"
              }`}
            >
              {hashAudit.valid ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
              {hashAudit.valid
                ? `${t.hashValidPrefix} (${events.length})`
                : `${t.hashTamperPrefix}${hashAudit.brokenAtSeqId}`}
            </span>
            <button
              type="button"
              data-testid="lang-toggle-btn"
              onClick={() => setLang(lang === "EN" ? "VI" : "EN")}
              className="border border-white/15 bg-white/5 px-2.5 py-1 text-slate-200 studio-transition hover:border-amber-400/60 hover:text-amber-300"
            >
              {lang === "EN" ? "VI" : "EN"}
            </button>
            <button
              type="button"
              data-testid="shortcuts-toggle-btn"
              onClick={() => setShowShortcuts((s) => !s)}
              aria-expanded={showShortcuts}
              title={t.shortcuts.legendLabel}
              className={`border px-2 py-1 studio-transition ${
                showShortcuts
                  ? "border-amber-400 bg-amber-500/15 text-amber-300"
                  : "border-white/15 bg-white/5 text-slate-300 hover:border-amber-400/60 hover:text-amber-300"
              }`}
            >
              ?
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav
          aria-label="Chronicle Workbench Sections"
          className="mx-auto flex max-w-[1440px] overflow-x-auto border-t border-white/10 px-4 sm:px-6"
        >
          {(
            [
              ["SAGA", t.tabs.SAGA],
              ["PGLITE", t.tabs.PGLITE],
              ["HYBRIDCACHE", t.tabs.HYBRIDCACHE],
              ["ADR", t.tabs.ADR],
              ["TIMERS_FENCING", t.tabs.TIMERS_FENCING],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              data-tab={key}
              onClick={() => setTab(key)}
              className={`whitespace-nowrap border-b-2 px-3.5 py-2.5 font-mono text-xs font-medium tracking-wide transition ${
                tab === key
                  ? "border-amber-400 text-amber-300"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
        {/* Live Telemetry Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="border border-white/10 bg-[#0D1117] p-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">{t.kpi.activeLedgerBalance}</div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-400">
              $
              {activeAccount
                ? (activeAccount.balanceCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })
                : "0.00"}
            </div>
            <div className="font-mono text-[10px] text-slate-500">
              {t.kpi.reservedPrefix}: ${activeAccount ? (activeAccount.reservedCents / 100).toFixed(2) : "0.00"} ·
              RowVer #{activeAccount?.rowVersion ?? 1}
            </div>
          </div>

          <div className="border border-white/10 bg-[#0D1117] p-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">{t.kpi.replayedLiveSteps}</div>
            <div className="mt-1 font-mono text-lg font-bold text-cyan-300">
              {stats.replayed} <span className="text-xs text-slate-500">{t.kpi.logLabel}</span> / {stats.live}{" "}
              <span className="text-xs text-slate-500">{t.kpi.liveLabel}</span>
            </div>
            <div className="font-mono text-[10px] text-slate-500">
              {t.kpi.sideEffectsExecuted}: {stats.sideEffects}
            </div>
          </div>

          <div className="border border-white/10 bg-[#0D1117] p-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">{t.kpi.lifoCompensations}</div>
            <div className="mt-1 font-mono text-lg font-bold text-amber-400">{stats.comp}</div>
            <div className="font-mono text-[10px] text-slate-500">{t.kpi.zeroOrphanedLocks}</div>
          </div>

          <div className="border border-white/10 bg-[#0D1117] p-3">
            <div className="font-mono text-[10px] uppercase text-slate-400">{t.kpi.transactionalOutbox}</div>
            <div className="mt-1 font-mono text-lg font-bold text-white">
              {outbox.filter((m) => m.state === "PENDING").length}{" "}
              <span className="text-xs font-normal text-amber-300">{t.kpi.pendingLabel}</span> ·{" "}
              {outbox.filter((m) => m.state === "DISPATCHED").length}{" "}
              <span className="text-xs font-normal text-emerald-300">{t.kpi.sentLabel}</span>
            </div>
            <div className="font-mono text-[10px] text-slate-500">
              {t.kpi.dlqQuarantined}: {outbox.filter((m) => m.state === "DEAD_LETTERED").length}
            </div>
          </div>

          <div className="col-span-2 border border-white/10 bg-[#0D1117] p-3 lg:col-span-1">
            <div className="font-mono text-[10px] uppercase text-slate-400">{t.kpi.eventIntegrity}</div>
            <div className={`mt-1 font-mono text-lg font-bold ${hashAudit.valid ? "text-emerald-400" : "text-rose-400"}`}>
              {hashAudit.valid ? t.kpi.sha256Verified : t.kpi.chainBroken}
            </div>
            <div className="font-mono text-[10px] text-slate-500">
              {events.length} {t.kpi.immutableLogFrames}
            </div>
          </div>
        </section>

        {/* Status Console Bar */}
        <div className="flex flex-col gap-2.5 border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 font-mono text-xs text-amber-200 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-2 md:items-center">
            <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400 md:mt-0" />
            <span className="min-w-0 break-words leading-relaxed">{statusLog}</span>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportAuditJson}
              className="inline-flex items-center gap-1 border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/20"
            >
              {exportedAudit ? <CheckCircle2 className="h-3 w-3" /> : <Download className="h-3 w-3" />}
              {exportedAudit ? t.console.exportedAuditJson : t.console.exportAuditJson}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] text-slate-200 hover:border-white/30"
            >
              <RotateCcw className="h-3 w-3" /> {t.console.resetCluster}
            </button>
          </div>
        </div>

        {/* TAB 1: SAGA & CRASH REPLAY */}
        {tab === "SAGA" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div className="space-y-3 xl:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300">
                    {t.saga.stageHeading}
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
                <Suspense fallback={<Stage3DSkeleton />}>
                  <DurablePipeline3D
                    stepStates={stepStates}
                    workflowStatus={workflowStatus}
                    outboxCount={outbox.length}
                    cameraPreset={cameraPreset}
                    hudBadge={t.saga.stageHudBadge}
                    paused={stagePaused}
                    cameraResetTick={cameraResetTick}
                    onTogglePause={() => setStagePaused((p) => !p)}
                  />
                </Suspense>
              </div>

              {/* Control Deck */}
              <div className="flex flex-col justify-between border border-white/10 bg-[#0D1117] p-4 xl:col-span-4">
                <div className="space-y-3">
                  <div className="border-b border-white/10 pb-2 font-mono text-xs font-semibold uppercase text-amber-300">
                    {t.saga.deckTitle}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1 font-mono text-[10px] text-slate-400">
                      <span>{t.saga.workflowIdLabel}</span>
                      <input
                        value={workflowId}
                        onChange={(e) => setWorkflowId(e.target.value)}
                        className="w-full border border-white/15 bg-[#080A0D] px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1 font-mono text-[10px] text-slate-400">
                      <span>{t.saga.amountUsdLabel}</span>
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
                    <span>{t.saga.sourceAccountLabel}</span>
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
                        <Play className="h-3.5 w-3.5 shrink-0" /> {t.saga.btnHappy}
                      </span>
                      <span className="text-[10px] text-emerald-400">{t.saga.btnHappyTag}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRunScenario("CRASH_STEP3")}
                      className="flex items-center justify-between border border-rose-500/50 bg-rose-500/15 px-3 py-2 font-mono text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
                    >
                      <span className="inline-flex items-center gap-2">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {t.saga.btnCrash}
                      </span>
                      <span className="text-[10px] text-rose-400">{t.saga.btnCrashTag}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRunScenario("REPLAY")}
                      className="flex items-center justify-between border border-cyan-500/50 bg-cyan-500/15 px-3 py-2 font-mono text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
                    >
                      <span className="inline-flex items-center gap-2">
                        <RefreshCw className="h-3.5 w-3.5 shrink-0" /> {t.saga.btnReplay}
                      </span>
                      <span className="text-[10px] text-cyan-400">{t.saga.btnReplayTag}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRunScenario("POISON_STEP5")}
                      className="flex items-center justify-between border border-amber-500/50 bg-amber-500/15 px-3 py-2 font-mono text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                    >
                      <span className="inline-flex items-center gap-2">
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" /> {t.saga.btnPoison}
                      </span>
                      <span className="text-[10px] text-amber-400">{t.saga.btnPoisonTag}</span>
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-3 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => handleDispatchOutbox(false)}
                    className="flex-1 border border-white/15 bg-white/5 px-2 py-1.5 text-slate-200 hover:border-emerald-400/60 hover:text-emerald-300"
                  >
                    {t.saga.btnRelayOutbox}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDispatchOutbox(true)}
                    className="flex-1 border border-white/15 bg-white/5 px-2 py-1.5 text-slate-200 hover:border-amber-400/60 hover:text-amber-300"
                  >
                    {t.saga.btnFailBroker}
                  </button>
                  <button
                    type="button"
                    onClick={handleTamperEvent}
                    className="w-full border border-rose-500/35 bg-rose-500/10 px-2 py-1.5 text-rose-300 hover:bg-rose-500/20"
                  >
                    {t.saga.btnTamper}
                  </button>
                </div>
              </div>
            </div>

            {/* Event Log & Outbox Split Tables */}
            <div className="cv-auto grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="border border-white/10 bg-[#0D1117] p-4 lg:col-span-8">
                <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="font-mono text-xs font-semibold uppercase text-slate-200">
                    {t.saga.eventHistoryHeading}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {events.length} {t.saga.eventsUnit}
                  </span>
                </div>
                <div className="max-h-[280px] overflow-auto">
                  <table className="w-full border-collapse text-left font-mono text-[11px]">
                    <thead className="sticky top-0 bg-[#11161F] text-[10px] uppercase text-slate-400">
                      <tr>
                        <th className="border-b border-white/10 px-2 py-1.5">{t.saga.colSeq}</th>
                        <th className="border-b border-white/10 px-2 py-1.5">{t.saga.colWorkflow}</th>
                        <th className="border-b border-white/10 px-2 py-1.5">{t.saga.colEventType}</th>
                        <th className="border-b border-white/10 px-2 py-1.5">{t.saga.colStep}</th>
                        <th className="border-b border-white/10 px-2 py-1.5">{t.saga.colStatus}</th>
                        <th className="border-b border-white/10 px-2 py-1.5">{t.saga.colSha256}</th>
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
                    {t.saga.outboxHeading}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {outbox.length} {t.saga.rowsUnit}
                  </span>
                </div>
                <div className="max-h-[280px] space-y-2 overflow-auto font-mono text-[11px]">
                  {outbox.length === 0 ? (
                    <div className="p-4 text-center text-slate-500">{t.saga.noOutboxYet}</div>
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
          <Suspense fallback={<TabPanelSkeleton label="HYDRATING PGLITE PG17 WORKBENCH..." />}>
            <PgliteWorkbenchTab
              t={t}
              lang={lang}
              pgMode={pgMode}
              sqlText={sqlText}
              setSqlText={setSqlText}
              sqlOutput={sqlOutput}
              onExecuteSql={handleExecuteSql}
            />
          </Suspense>
        )}

        {/* TAB 3: .NET 10 HYBRIDCACHE & NATIVE AOT LAB */}
        {tab === "HYBRIDCACHE" && (
          <Suspense fallback={<TabPanelSkeleton label="HYDRATING HYBRIDCACHE BENCHMARK LAB..." />}>
            <HybridCacheLabTab
              t={t}
              concurrentReqs={concurrentReqs}
              setConcurrentReqs={setConcurrentReqs}
              originDbMs={originDbMs}
              setOriginDbMs={setOriginDbMs}
              stampede={stampede}
            />
          </Suspense>
        )}

        {/* TAB 4: ARCHITECTURE & CTO BRIEF */}
        {tab === "ADR" && (
          <Suspense fallback={<TabPanelSkeleton label="HYDRATING ARCHITECTURE DOSSIER..." />}>
            <ArchitectureAdrTab
              t={t}
              copiedCto={copiedCto}
              exportedAudit={exportedAudit}
              onCopyCtoBrief={handleCopyCtoBrief}
              onExportAuditJson={handleExportAuditJson}
            />
          </Suspense>
        )}

        {/* TAB 5: DURABLE TIMERS & FENCING GUARD */}
        {tab === "TIMERS_FENCING" && (
          <Suspense fallback={<TabPanelSkeleton label="HYDRATING TIMER WHEEL & FENCING GUARD..." />}>
            <TimersFencingTab
              t={t}
              cronExpr={cronExpr}
              setCronExpr={setCronExpr}
              misfirePolicy={misfirePolicy}
              setMisfirePolicy={setMisfirePolicy}
              outageMinutes={outageMinutes}
              setOutageMinutes={setOutageMinutes}
              simulateSigkill={simulateSigkill}
              setSimulateSigkill={setSimulateSigkill}
              timerResult={timerResult}
              timerError={timerError}
              onRunTimerReplay={handleRunTimerReplay}
              partitionKey={PARTITION_KEY}
              fencingResult={fencingResult}
              onAcquireApac={handleAcquireApac}
              onFailoverUsEast={handleFailoverUsEast}
              onFireZombieAttack={handleFireZombieAttack}
              onValidLeaderCommit={handleValidLeaderCommit}
              onResetFencing={handleResetFencing}
              exportedAudit={exportedAudit}
              onExportAuditJson={handleExportAuditJson}
            />
          </Suspense>
        )}
      </main>

      {showShortcuts && (
        <aside
          data-testid="shortcut-legend-pill"
          aria-label={t.shortcuts.title}
          className="fixed bottom-4 right-4 z-50 w-[min(320px,calc(100vw-2rem))] border border-amber-400/35 bg-[#080A0D]/90 p-3 font-mono text-[11px] text-slate-200 shadow-2xl backdrop-blur-md studio-transition"
        >
          <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
            <span className="text-[10px] font-bold tracking-wider text-amber-300">{t.shortcuts.title}</span>
            <button
              type="button"
              onClick={() => setShowShortcuts(false)}
              className="border border-white/15 px-1.5 py-0.5 text-[9px] text-slate-400 hover:border-amber-400/50 hover:text-white"
            >
              {t.shortcuts.closeBtn}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{t.shortcuts.tabsLabel}</span>
              <kbd className="border border-white/15 bg-white/5 px-1.5 py-0.5 text-amber-300">1-5</kbd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{t.shortcuts.playPauseLabel}</span>
              <kbd className="border border-white/15 bg-white/5 px-1.5 py-0.5 text-amber-300">Space</kbd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{t.shortcuts.resetCamLabel}</span>
              <kbd className="border border-white/15 bg-white/5 px-1.5 py-0.5 text-amber-300">R</kbd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">{t.shortcuts.langLabel}</span>
              <kbd className="border border-white/15 bg-white/5 px-1.5 py-0.5 text-amber-300">L</kbd>
            </div>
            <div className="col-span-2 flex items-center justify-between gap-2 border-t border-white/10 pt-1.5">
              <span className="text-slate-400">{t.shortcuts.legendLabel}</span>
              <kbd className="border border-white/15 bg-white/5 px-1.5 py-0.5 text-amber-300">?</kbd>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
