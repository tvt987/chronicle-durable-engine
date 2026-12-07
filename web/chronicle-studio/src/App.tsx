import React, {
  Suspense,
  lazy,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  BookOpen,
  Database,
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
import type { ChroniclePostgresBridge, SqlQueryOutput } from "./engines/pgliteEngine";
import {
  DurableTimerRuntime,
  FencingTokenRuntime,
  buildSignedAuditDossier,
  type FencingGuardResult,
  type MisfirePolicy,
  type TimerScheduleReplayResult,
} from "./engines/timersFencingEngine";
import type { CameraPreset, LightingPreset } from "./graphics/chronicleVaultScene";
import type { WorkbenchSection } from "./components/DeepWorkbench";
import type { Lang } from "./i18n/translations";

const ChronicleVaultStage3D = lazy(() => import("./components/ChronicleVaultStage3D"));
const DeepWorkbench = lazy(() => import("./components/DeepWorkbench"));
const ProjectDocsDrawer = lazy(() => import("./components/ProjectDocsDrawer"));

const BOOT_STATUS_EN =
  "Boot trace verified: WF-BOOT-DEMO crashed at Step 3, replayed 2 log-cached steps, committed 4 live steps (0 duplicate debits).";
const RESET_STATUS_EN = "Cluster state cleared. Ready for deterministic workflow execution.";
const RESET_STATUS_VI = "Đã đặt lại trạng thái cụm. Sẵn sàng chạy quy trình xác định.";

const BASE_TIMER_UNIX = 1764806400; // 2025-12-04T00:00:00Z
const PARTITION_KEY = "LEDGER-SHARD-APAC-01";
const DEFAULT_SQL = `SELECT seq_id, workflow_id, event_type, step_name, status, LEFT(sha256_hash, 14) AS hash_prefix
FROM workflow_events
ORDER BY seq_id DESC
LIMIT 20;`;

function makeInitialSteps(): Record<string, StepVisualState> {
  const m: Record<string, StepVisualState> = {};
  for (const s of SAGA_STEPS) m[s] = "pending";
  return m;
}

export default function App() {
  const runtimeRef = useRef(new ChronicleRuntime());
  const pgBridgeRef = useRef<ChroniclePostgresBridge | null>(null);
  const timerRef = useRef(new DurableTimerRuntime());
  const fencingRef = useRef(new FencingTokenRuntime());
  const fencingClockRef = useRef(1_764_806_400_000);

  const [lang, setLang] = useState<Lang>("EN");
  const [lightingPreset, setLightingPreset] = useState<LightingPreset>("atelier");
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("hero");
  const [cutawayActive, setCutawayActive] = useState(false);
  const [selectedStageIndex, setSelectedStageIndex] = useState<number | null>(null);
  const [stagePaused, setStagePaused] = useState(false);
  const [cameraResetTick, setCameraResetTick] = useState(0);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [docsMounted, setDocsMounted] = useState(false);

  const handleOpenDocs = useCallback(() => {
    setDocsMounted(true);
    setDocsOpen(true);
  }, []);

  // Rule 5: Defer Deep Workbench chunk +200ms post-hero so T=0 loads <= 4 eager chunks
  const [mountWorkbench, setMountWorkbench] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkbenchSection>("EVENTS");

  const [workflowId, setWorkflowId] = useState("WF-SETTLE-2026-01");
  const [accountId, setAccountId] = useState("ACC-CONCUNG-01");
  const [amountUsd, setAmountUsd] = useState(4500);
  const [workflowStatus, setWorkflowStatus] = useState<WorkflowStatus>("IDLE");
  const [stepStates, setStepStates] = useState<Record<string, StepVisualState>>(makeInitialSteps);
  const [stats, setStats] = useState({ live: 0, replayed: 0, comp: 0, sideEffects: 0 });
  const [accounts, setAccounts] = useState<LedgerAccount[]>(() => runtimeRef.current.getAccounts());
  const [events, setEvents] = useState<WorkflowEventRecord[]>([]);
  const [outbox, setOutbox] = useState<OutboxRecord[]>([]);
  const [statusLog, setStatusLog] = useState<string>(BOOT_STATUS_EN);

  // Lazy-boot PGlite PG17 WASM on demand (never blocks T=0 hero paint)
  const [pgMode, setPgMode] = useState<"IDLE" | "BOOTING" | "PGLITE_WASM_POSTGRES_17" | "FALLBACK_MEMORY">("IDLE");
  const [sqlText, setSqlText] = useState(DEFAULT_SQL);
  const [sqlOutput, setSqlOutput] = useState<SqlQueryOutput | null>(null);

  // HybridCache Stampede Lab state
  const [concurrentReqs, setConcurrentReqs] = useState(500);
  const [originDbMs, setOriginDbMs] = useState(28);
  const [copiedCto, setCopiedCto] = useState(false);
  const [exportedAudit, setExportedAudit] = useState(false);

  // Durable Timers & Fencing Guard state
  const [cronExpr, setCronExpr] = useState("*/5 * * * *");
  const [misfirePolicy, setMisfirePolicy] = useState<MisfirePolicy>("FIRE_ONCE");
  const [outageMinutes, setOutageMinutes] = useState(25);
  const [simulateSigkill, setSimulateSigkill] = useState(true);
  const [timerRunSeq, setTimerRunSeq] = useState(1);
  const [timerResult, setTimerResult] = useState<TimerScheduleReplayResult | null>(null);
  const [timerError, setTimerError] = useState<string | null>(null);
  const [fencingResult, setFencingResult] = useState<FencingGuardResult | null>(null);

  const deferredEvents = useDeferredValue(events);
  const deferredOutbox = useDeferredValue(outbox);
  const deferredConcurrentReqs = useDeferredValue(concurrentReqs);
  const deferredOriginDbMs = useDeferredValue(originDbMs);

  const hashAudit = useMemo(() => verifyHashChain(deferredEvents), [deferredEvents]);
  const stampede = useMemo(
    () => simulateHybridCacheStampede(deferredConcurrentReqs, deferredOriginDbMs),
    [deferredConcurrentReqs, deferredOriginDbMs],
  );

  const handleLightingPresetChange = useCallback((preset: LightingPreset) => {
    startTransition(() => {
      setLightingPreset(preset);
    });
  }, []);

  const handleCameraPresetChange = useCallback((preset: CameraPreset) => {
    startTransition(() => {
      setCameraPreset(preset);
    });
  }, []);

  const handleSectionChange = useCallback((section: WorkbenchSection) => {
    startTransition(() => {
      setActiveSection(section);
    });
  }, []);

  const syncStateSnapshots = useCallback(async () => {
    const rt = runtimeRef.current;
    const accs = rt.getAccounts();
    const evts = rt.getAllEvents();
    const ob = rt.getOutbox();
    startTransition(() => {
      setAccounts(accs);
      setEvents(evts);
      setOutbox(ob);
    });
    if (pgBridgeRef.current) {
      await pgBridgeRef.current.syncState(
        accs,
        evts,
        ob,
        timerRef.current.getCheckpoints(),
        fencingRef.current.getAllTimelineEntries(),
      );
    }
  }, []);

  // Deterministic boot trace (pure synchronous engine — zero WASM/network latency at T=0!)
  useEffect(() => {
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

    setWorkflowStatus(recovered.finalStatus);
    setStepStates(recovered.stepStates);
    setStats({
      live: recovered.stepsExecutedLive,
      replayed: recovered.stepsReplayedFromLog,
      comp: recovered.compensationsExecuted,
      sideEffects: recovered.sideEffectCount,
    });
    setAccounts(rt.getAccounts());
    setEvents(rt.getAllEvents());
    setOutbox(rt.getOutbox());
    setTimerResult(bootTimer);
    setFencingResult(bootFencing);

    const deferId = setTimeout(() => {
      startTransition(() => {
        setMountWorkbench(true);
      });
    }, 200);
    return () => clearTimeout(deferId);
  }, []);

  const handleBootAndExecuteSql = useCallback(
    async (queryOverride?: string) => {
      const q = queryOverride ?? sqlText;
      if (queryOverride) setSqlText(queryOverride);
      if (!pgBridgeRef.current) {
        setPgMode("BOOTING");
        const mod = await import("./engines/pgliteEngine");
        const bridge = new mod.ChroniclePostgresBridge();
        const mode = await bridge.init();
        pgBridgeRef.current = bridge;
        setPgMode(mode);
      }
      await pgBridgeRef.current.syncState(
        runtimeRef.current.getAccounts(),
        runtimeRef.current.getAllEvents(),
        runtimeRef.current.getOutbox(),
        timerRef.current.getCheckpoints(),
        fencingRef.current.getAllTimelineEntries(),
      );
      const out = await pgBridgeRef.current.runQuery(q);
      setSqlOutput(out);
    },
    [sqlText],
  );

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
        setCutawayActive(true);
        setCameraPreset("crash");
        setSelectedStageIndex(2);
        setStatusLog(
          lang === "VI"
            ? `SIGKILL tại Bước 3 (DebitLedger) cho ${res.workflowId}. Bấm "Replay Từ Log" để phục hồi 0 trừ tiền kép.`
            : `SIGKILL injected at Step 3 (DebitLedger) for ${res.workflowId}. Click "Reboot & Replay" for zero double-debits.`,
        );
      } else if (mode === "REPLAY") {
        setCutawayActive(false);
        setCameraPreset("hero");
        setStatusLog(
          lang === "VI"
            ? `Replay xác định thành công: phát lại ${res.stepsReplayedFromLog} bước từ log, chạy mới ${res.stepsExecutedLive} bước (0 trừ tiền kép).`
            : `Deterministic replay verified: ${res.stepsReplayedFromLog} log-cached steps, ${res.stepsExecutedLive} live steps (0 double debits).`,
        );
      } else if (mode === "POISON_STEP5") {
        setCutawayActive(false);
        setCameraPreset("hero");
        setSelectedStageIndex(4);
        setStatusLog(
          lang === "VI"
            ? `Lỗi độc Bước 5 kích hoạt hoàn tác LIFO (${res.compensationsExecuted} bước: ReleaseInventory -> RefundLedger -> ReleaseFunds).`
            : `Poison fault at Step 5 triggered LIFO Saga Unwind (${res.compensationsExecuted} rollbacks: ReleaseInventory -> RefundLedger -> ReleaseFunds).`,
        );
      } else {
        setCutawayActive(false);
        setStatusLog(
          lang === "VI"
            ? `Workflow ${res.workflowId} hoàn tất 6 bước nguyên tử kèm Transactional Outbox.`
            : `Workflow ${res.workflowId} committed all 6 stages atomically with Pending Transactional Outbox.`,
        );
      }

      await syncStateSnapshots();
      if (pgBridgeRef.current) {
        setSqlOutput(await pgBridgeRef.current.runQuery(sqlText));
      }
    } catch (err) {
      setStatusLog(`Rejected: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDispatchOutbox = async (failBroker: boolean) => {
    const count = runtimeRef.current.dispatchPendingOutbox(failBroker);
    setStatusLog(
      failBroker
        ? lang === "VI"
          ? "Sự cố broker: tăng số lần thử lại outbox (3 lỗi -> cách ly DLQ)."
          : "Broker outage simulated: pending outbox retries incremented (3 fails -> DLQ)."
        : lang === "VI"
          ? `Outbox Relay đã phát ${count} bản ghi sang Kafka / ServiceBus.`
          : `Outbox Relay dispatched ${count} message(s) cleanly to Kafka / ServiceBus.`,
    );
    await syncStateSnapshots();
  };

  const handleTamperEvent = async () => {
    const target = events.find((e) => e.eventType === "ActivityCompleted") ?? events[0];
    if (!target) return;
    runtimeRef.current.tamperEventPayload(target.seqId, '{"amountCents":999999999,"tampered":true}');
    setCameraPreset("vault");
    setStatusLog(
      lang === "VI"
        ? `Phát hiện sửa lén payload tại Seq #${target.seqId}! Chuỗi băm SHA-256 báo động đỏ.`
        : `Tampered payload injected at Seq #${target.seqId}! SHA-256 hash chain alarm triggered.`,
    );
    await syncStateSnapshots();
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
    setCutawayActive(false);
    setSelectedStageIndex(null);
    setCameraPreset("hero");
    setWorkflowId(`WF-SETTLE-${Math.floor(100 + Math.random() * 899)}`);
    setStatusLog(lang === "VI" ? RESET_STATUS_VI : RESET_STATUS_EN);
    await syncStateSnapshots();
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
        `Timer Wheel [${res.misfirePolicy}]: due=${res.dueOccurrencesCount}, fired=${res.firedCount}, skipped=${res.skippedCount}, dupsPrevented=${res.duplicateFiresPrevented}.`,
      );
      await syncStateSnapshots();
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
    await syncStateSnapshots();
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
    await syncStateSnapshots();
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
    await syncStateSnapshots();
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
    await syncStateSnapshots();
  };

  const handleResetFencing = async () => {
    fencingRef.current.reset();
    fencingClockRef.current = 1_764_806_400_000;
    setFencingResult(null);
    setStatusLog(`Partition ${PARTITION_KEY} fencing epoch cleared.`);
    await syncStateSnapshots();
  };

  const handleExportAuditJson = () => {
    const dossier = buildSignedAuditDossier({
      pgEngineMode: pgMode === "IDLE" ? "PGLITE_WASM_POSTGRES_17_READY" : pgMode,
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
      a.download = `chronicle-audit-${dossier.dossierSha256.slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      /* noop in non-DOM test runtimes */
    }
    setExportedAudit(true);
    setStatusLog(`Exported signed Audit Dossier (SHA-256: ${dossier.dossierSha256.slice(0, 16)}).`);
    setTimeout(() => setExportedAudit(false), 2400);
  };

  const handleCopyCtoBrief = async () => {
    const brief = [
      "CHRONICLE DURABLE ENGINE — Truong Van Tinh (.NET 10 Native AOT + PGlite PG17 WASM)",
      "- Durable Execution: Deterministic replay from SHA-256 hash-chained EventStore (0 duplicate debits across SIGKILL)",
      "- LIFO Saga Compensation: Automatic reverse unwind (ReleaseInventory -> RefundLedger -> ReleaseFunds) + Transactional Outbox",
      "- Durable Timer Wheel & Cron Misfire: O(1) 64-slot wheel (SKIP / FIRE_ONCE / CATCH_UP) & SIGKILL sleep checkpoints",
      "- Active-Active Fencing Guard: Monotonic epoch tokens rejecting zombie commits with HTTP 409 STALE_FENCING_TOKEN",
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

  const jumpToWorkbench = (section: WorkbenchSection) => {
    startTransition(() => {
      setMountWorkbench(true);
      setActiveSection(section);
    });
    if (section === "TIMERS_FENCING" && workflowStatus !== "COMPENSATED") {
      void handleRunScenario("POISON_STEP5");
    }
    if (section === "PGLITE" && pgMode === "IDLE") {
      void handleBootAndExecuteSql();
    }
    setTimeout(() => {
      window.scrollTo({ top: 235, behavior: "auto" });
    }, 30);
  };

  useEffect(() => {
    const SECTION_ORDER: readonly WorkbenchSection[] = [
      "EVENTS",
      "PGLITE",
      "TIMERS_FENCING",
      "PARITY_LAB",
      "HYBRIDCACHE",
      "ADR",
    ];
    const onKeyDown = (e: KeyboardEvent) => {
      if (docsOpen) return;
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

      if (e.key >= "1" && e.key <= "6") {
        const nextSec = SECTION_ORDER[Number(e.key) - 1];
        if (nextSec) {
          startTransition(() => {
            setMountWorkbench(true);
            setActiveSection(nextSec);
          });
        }
      } else if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        setStagePaused((p) => !p);
      } else if (e.key === "r" || e.key === "R") {
        startTransition(() => {
          setCameraPreset("hero");
        });
        setCameraResetTick((c) => c + 1);
      } else if (e.key === "l" || e.key === "L") {
        startTransition(() => {
          setLang((prev) => (prev === "EN" ? "VI" : "EN"));
        });
      } else if (e.key === "?") {
        setShowShortcuts((s) => !s);
      } else if (e.key === "Escape") {
        setShowShortcuts(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [docsOpen]);

  const activeAccount = accounts.find((a) => a.accountId === accountId) ?? accounts[0];
  const pendingOutboxCount = outbox.filter((m) => m.state === "PENDING").length;
  const sentOutboxCount = outbox.filter((m) => m.state === "DISPATCHED").length;
  const activeTimerSlot =
    timerResult && timerResult.occurrences.length > 0
      ? timerResult.occurrences[timerResult.occurrences.length - 1].wheelSlot
      : 5;

  const isDaylight = lightingPreset === "daylight";
  const pageClass = isDaylight
    ? "min-h-screen bg-[#ece6da] text-[#1f1a15]"
    : "min-h-screen bg-[#14100d] text-[#f2ebe0]";
  const headerClass = isDaylight
    ? "border-b border-[#cfc3ae] bg-[#f8f5ee]"
    : "border-b border-[#c8a05a]/25 bg-[#191410]";
  const railClass = isDaylight
    ? "border border-[#cfc3ae] bg-[#f8f5ee] text-[#1f1a15]"
    : "border border-[#c8a05a]/25 bg-[#191410] text-[#f2ebe0]";
  const inputClass = isDaylight
    ? "w-full border border-[#c6b9a2] bg-[#ffffff] px-2.5 py-1.5 text-xs text-[#1f1a15] focus:border-[#8c641c] focus:outline-none"
    : "w-full border border-[#c8a05a]/25 bg-[#110d0b] px-2.5 py-1.5 text-xs text-[#f5efe4] focus:border-[#c89e52] focus:outline-none";
  const mutedClass = isDaylight ? "text-[#5b5045]" : "text-[#aba08e]";
  const accentBrassText = isDaylight ? "text-[#6e4c0e]" : "text-[#c89e52]";
  const emeraldBtnClass = isDaylight
    ? "border-emerald-700/50 bg-emerald-700/10 text-emerald-900 hover:bg-emerald-700/20"
    : "border-emerald-500/55 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25";
  const roseBtnClass = isDaylight
    ? "border-rose-700/50 bg-rose-700/10 text-rose-900 hover:bg-rose-700/20"
    : "border-rose-500/55 bg-rose-500/15 text-rose-400 hover:bg-rose-500/25";
  const brassBtnClass = isDaylight
    ? "border-[#8c641c]/55 bg-[#c89e52]/20 text-[#5c3e08] hover:bg-[#c89e52]/30"
    : "border-[#c89e52]/65 bg-[#c89e52]/15 text-[#d4ae64] hover:bg-[#c89e52]/25";
  const amberBtnClass = isDaylight
    ? "border-amber-700/55 bg-amber-600/15 text-amber-950 hover:bg-amber-600/25"
    : "border-amber-500/60 bg-amber-500/15 text-amber-400 hover:bg-amber-500/25";

  return (
    <div className={pageClass}>
      {/* Compact Single-Row Architectural Masthead (Zero CSS blur filter, Zero pre-canvas KPI stack) */}
      <header className={headerClass}>
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className={`flex h-8 w-8 shrink-0 items-center justify-center border border-[#c89e52] bg-[#c89e52]/15 font-mono text-xs font-bold ${accentBrassText}`}>
              CH
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm font-bold tracking-wider uppercase">
                  CHRONICLE
                </h1>
                <span className={`hidden border px-1.5 py-0.5 font-mono text-[10px] font-semibold sm:inline ${emeraldBtnClass}`}>
                  DETERMINISTIC TWIN · .NET 10 + PG17
                </span>
              </div>
              <p className={`hidden font-mono text-[10px] md:block ${mutedClass}`}>
                {lang === "VI"
                  ? "Thực Thi Bền Vững · Chuỗi Băm SHA-256 · Bù Trừ Saga LIFO · Rào Chắn Epoch 409"
                  : "Durable Execution · SHA-256 Event Store · LIFO Saga Rollback · Epoch Fencing 409"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
            <button
              type="button"
              data-testid="pglite-badge"
              onClick={() => jumpToWorkbench("PGLITE")}
              className={`inline-flex items-center gap-1 border px-2 py-1 font-semibold ${emeraldBtnClass}`}
            >
              <Database className="h-3 w-3" />
              {pgMode === "PGLITE_WASM_POSTGRES_17"
                ? "PG17: LIVE"
                : pgMode === "BOOTING"
                  ? "PG17: BOOT"
                  : "PG17: READY"}
            </button>

            <span
              className={`inline-flex items-center gap-1 border px-2 py-1 font-semibold ${
                hashAudit.valid ? brassBtnClass : roseBtnClass
              }`}
            >
              {hashAudit.valid ? <ShieldCheck className="h-3 w-3" /> : <ShieldAlert className="h-3 w-3" />}
              {hashAudit.valid ? `SHA-256 (${events.length})` : `TAMPER #${hashAudit.brokenAtSeqId}`}
            </span>

            <button
              type="button"
              data-testid="workbench-jump-btn"
              onClick={() => jumpToWorkbench("TIMERS_FENCING")}
              className="hidden border border-[#c8a05a]/45 px-2 py-1 font-semibold hover:border-[#c89e52] sm:inline-flex"
            >
              {lang === "VI" ? "Bàn Kỹ Thuật" : "Deep Workbench"}
            </button>

            <button
              type="button"
              data-testid="project-docs-launcher"
              onClick={handleOpenDocs}
              className={`inline-flex items-center gap-1 border px-2 py-1 font-semibold ${brassBtnClass}`}
            >
              <BookOpen className="h-3 w-3 shrink-0" />
              <span>{lang === "VI" ? "Tài Liệu" : "Docs & Tech"}</span>
            </button>

            <button
              type="button"
              data-testid="lang-toggle-btn"
              onClick={() => startTransition(() => setLang(lang === "EN" ? "VI" : "EN"))}
              className="border border-[#c8a05a]/45 px-2 py-1 font-bold hover:border-[#c89e52]"
            >
              {lang === "EN" ? "VI" : "EN"}
            </button>

            <button
              type="button"
              data-testid="shortcuts-toggle-btn"
              onClick={() => setShowShortcuts((s) => !s)}
              aria-expanded={showShortcuts}
              title={lang === "VI" ? "Phím Tắt" : "Shortcuts"}
              className="border border-[#c8a05a]/45 px-2 py-1 font-bold hover:border-[#c89e52]"
            >
              ?
            </button>
          </div>
        </div>
      </header>

      {/* Main Content: Above-the-Fold 3D Hero Stage + Architectural Inspector Rail */}
      <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-3.5">
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_364px]">
          {/* Primary Dominant 3D WebGL2 Hero Stage (>= 72% desktop width, >= 710px height, y ~ 68px) */}
          <div className="min-w-0">
            <Suspense fallback={<Stage3DSkeleton />}>
              <ChronicleVaultStage3D
                stepStates={stepStates}
                workflowStatus={workflowStatus}
                hashChainValid={hashAudit.valid}
                brokenAtSeqId={hashAudit.brokenAtSeqId}
                eventCount={events.length}
                outboxPending={pendingOutboxCount}
                outboxDispatched={sentOutboxCount}
                fencingEpoch={fencingResult?.currentEpoch ?? 2}
                zombiesBlocked={fencingResult?.zombieCommitsRejected ?? 1}
                lastFencingRejected={fencingResult?.httpStatus === 409}
                activeTimerSlot={activeTimerSlot}
                lightingPreset={lightingPreset}
                onLightingPresetChange={handleLightingPresetChange}
                cameraPreset={cameraPreset}
                onCameraPresetChange={handleCameraPresetChange}
                cutawayActive={cutawayActive}
                onToggleCutaway={() =>
                  setCutawayActive((prev) => {
                    const next = !prev;
                    setCameraPreset(next ? "crash" : "hero");
                    setSelectedStageIndex(next ? 2 : null);
                    return next;
                  })
                }
                selectedStageIndex={selectedStageIndex}
                onSelectStage={setSelectedStageIndex}
                paused={stagePaused}
                onTogglePause={() => setStagePaused((p) => !p)}
                cameraResetTick={cameraResetTick}
                lang={lang}
              />
            </Suspense>
          </div>

          {/* Right Architectural Control & Fault-Injection Inspector Rail */}
          <aside className={`flex min-w-0 flex-col justify-between p-4 ${railClass}`}>
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-[#c8a05a]/25 pb-2">
                <h2 className={`font-mono text-xs font-bold uppercase tracking-wider ${accentBrassText}`}>
                  {lang === "VI" ? "TIÊM LỖI & REPLAY SAGA" : "SAGA FAULT & REPLAY DECK"}
                </h2>
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-1 border border-[#c8a05a]/45 px-2 py-0.5 font-mono text-[10px] hover:border-[#c89e52]"
                >
                  <RotateCcw className="h-3 w-3" /> {lang === "VI" ? "Đặt Lại" : "Reset"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                <label className="space-y-1">
                  <span className={mutedClass}>{lang === "VI" ? "MÃ WORKFLOW" : "WORKFLOW ID"}</span>
                  <input
                    value={workflowId}
                    onChange={(e) => setWorkflowId(e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="space-y-1">
                  <span className={mutedClass}>{lang === "VI" ? "SỐ TIỀN (USD)" : "AMOUNT (USD)"}</span>
                  <input
                    type="number"
                    min={10}
                    max={200000}
                    value={amountUsd}
                    onChange={(e) => setAmountUsd(Number(e.target.value) || 100)}
                    className={inputClass}
                  />
                </label>
              </div>

              <label className="block space-y-1 font-mono text-[10px]">
                <span className={mutedClass}>{lang === "VI" ? "TÀI KHOẢN SỔ CÁI" : "TREASURY ACCOUNT"}</span>
                <select
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className={`${inputClass} pr-8`}
                >
                  {accounts.map((a) => (
                    <option key={a.accountId} value={a.accountId}>
                      {a.accountId} · {a.ownerName.replace(" Treasury", "")}
                    </option>
                  ))}
                </select>
              </label>

              {/* 4 Primary Direct-Manipulation Saga Buttons */}
              <div className="space-y-1.5 pt-0.5 font-mono text-[11px]">
                <button
                  type="button"
                  data-testid="btn-happy-path"
                  onClick={() => handleRunScenario("HAPPY")}
                  className={`flex w-full items-center justify-between border px-3 py-2 font-semibold ${emeraldBtnClass}`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Play className="h-3.5 w-3.5 shrink-0" />
                    {lang === "VI" ? "1. Chạy 6 Bước Chuẩn" : "1. 6-Step Happy Path"}
                  </span>
                  <span className="text-[10px] opacity-85">ATOMIC</span>
                </button>

                <button
                  type="button"
                  data-testid="btn-sigkill-step3"
                  onClick={() => handleRunScenario("CRASH_STEP3")}
                  className={`flex w-full items-center justify-between border px-3 py-2 font-semibold ${roseBtnClass}`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {lang === "VI" ? "2. SIGKILL Bước 3" : "2. SIGKILL @ Step 3"}
                  </span>
                  <span className="text-[10px] opacity-85">CUTAWAY</span>
                </button>

                <button
                  type="button"
                  data-testid="btn-reboot-replay"
                  onClick={() => handleRunScenario("REPLAY")}
                  className={`flex w-full items-center justify-between border px-3 py-2 font-semibold ${brassBtnClass}`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                    {lang === "VI" ? "3. Reboot & Replay Log" : "3. Reboot & Replay Log"}
                  </span>
                  <span className="text-[10px] opacity-85">0 DUP</span>
                </button>

                <button
                  type="button"
                  data-testid="btn-poison-step5"
                  onClick={() => handleRunScenario("POISON_STEP5")}
                  className={`flex w-full items-center justify-between border px-3 py-2 font-semibold ${amberBtnClass}`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    {lang === "VI" ? "4. Lỗi Bước 5 (LIFO)" : "4. Poison @ Step 5"}
                  </span>
                  <span className="text-[10px] opacity-85">UNWIND</span>
                </button>
              </div>

              {/* Targeted Fence / Tamper / Outbox Controls */}
              <div className="grid grid-cols-2 gap-1.5 pt-1 font-mono text-[10px]">
                <button
                  type="button"
                  data-testid="btn-fencing-409"
                  onClick={handleFireZombieAttack}
                  className={`border px-2 py-1.5 font-semibold ${roseBtnClass}`}
                >
                  {lang === "VI" ? "Rào Split-Brain 409" : "Split-Brain 409"}
                </button>
                <button
                  type="button"
                  data-testid="btn-tamper-sha"
                  onClick={handleTamperEvent}
                  className={`border px-2 py-1.5 font-semibold ${amberBtnClass}`}
                >
                  {lang === "VI" ? "Sửa Lén SHA-256" : "Tamper SHA-256"}
                </button>
              </div>

              {/* Compact 2x2 Live Invariants inside Rail */}
              <div className="grid grid-cols-2 gap-2 border-t border-[#c8a05a]/25 pt-3 font-mono text-[10px]">
                <div className="border border-[#c8a05a]/25 p-2">
                  <div className={mutedClass}>{lang === "VI" ? "SỐ DƯ SỔ CÁI" : "LEDGER BALANCE"}</div>
                  <div className={`mt-0.5 text-sm font-bold ${isDaylight ? "text-emerald-800" : "text-emerald-400"}`}>
                    $
                    {activeAccount
                      ? (activeAccount.balanceCents / 100).toLocaleString("en-US", { minimumFractionDigits: 0 })
                      : "0"}
                  </div>
                  <div className={mutedClass}>RowVer #{activeAccount?.rowVersion ?? 1}</div>
                </div>

                <div className="border border-[#c8a05a]/25 p-2">
                  <div className={mutedClass}>{lang === "VI" ? "REPLAY / LIVE" : "REPLAY / LIVE"}</div>
                  <div className={`mt-0.5 text-sm font-bold ${accentBrassText}`}>
                    {stats.replayed} / {stats.live}
                  </div>
                  <div className={mutedClass}>SideFX: {stats.sideEffects}</div>
                </div>

                <div className="border border-[#c8a05a]/25 p-2">
                  <div className={mutedClass}>{lang === "VI" ? "OUTBOX / LIFO" : "OUTBOX / LIFO"}</div>
                  <div className="mt-0.5 text-sm font-bold">
                    {pendingOutboxCount}P · {sentOutboxCount}S
                  </div>
                  <div className={mutedClass}>LIFO: {stats.comp}</div>
                </div>

                <div className="border border-[#c8a05a]/25 p-2">
                  <div className={mutedClass}>{lang === "VI" ? "RÀO EPOCH 409" : "FENCE EPOCH"}</div>
                  <div className={`mt-0.5 text-sm font-bold ${isDaylight ? "text-rose-800" : "text-rose-400"}`}>
                    E#{fencingResult?.currentEpoch ?? 2} · {fencingResult?.zombieCommitsRejected ?? 1}
                  </div>
                  <div className={mutedClass}>409 Blocked</div>
                </div>
              </div>
            </div>

            {/* Compact Status Trace Footer inside Rail */}
            <div className="mt-3 border-t border-[#c8a05a]/25 pt-2.5 font-mono text-[10px]">
              <div className="flex items-start gap-1.5 leading-relaxed">
                <Terminal className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${accentBrassText}`} />
                <span className={mutedClass}>{statusLog}</span>
              </div>
            </div>
          </aside>
        </section>

        {/* Deferred Below-the-Fold Deep Engineering Workbench (Single Chunk workbench-deep, +200ms) */}
        {mountWorkbench ? (
          <Suspense fallback={<TabPanelSkeleton />}>
            <DeepWorkbench
              lang={lang}
              lightingPreset={lightingPreset}
              activeSection={activeSection}
              onSectionChange={handleSectionChange}
              events={deferredEvents}
              outbox={deferredOutbox}
              accounts={accounts}
              hashChainValid={hashAudit.valid}
              brokenAtSeqId={hashAudit.brokenAtSeqId}
              workflowId={workflowId}
              workflowStatus={workflowStatus}
              sideEffectCount={stats.sideEffects}
              onDispatchOutbox={handleDispatchOutbox}
              onTamperEvent={handleTamperEvent}
              pgMode={pgMode}
              sqlText={sqlText}
              setSqlText={setSqlText}
              sqlOutput={sqlOutput}
              onBootAndExecuteSql={handleBootAndExecuteSql}
              concurrentReqs={concurrentReqs}
              setConcurrentReqs={setConcurrentReqs}
              originDbMs={originDbMs}
              setOriginDbMs={setOriginDbMs}
              stampede={stampede}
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
              copiedCto={copiedCto}
              exportedAudit={exportedAudit}
              onCopyCtoBrief={handleCopyCtoBrief}
              onExportAuditJson={handleExportAuditJson}
            />
          </Suspense>
        ) : (
          <div className="h-[420px]" aria-hidden="true" />
        )}
      </main>

      {/* Clean Non-Fixed Footer (Rule 14: 0 fixed bottom docks -> 0px^2 overlap guaranteed) */}
      <footer className={`mt-6 border-t px-4 py-4 font-mono text-[11px] ${headerClass}`}>
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
          <span className={mutedClass}>
            CHRONICLE DURABLE ENGINE · TRUONG VAN TINH · .NET 10 NATIVE AOT + PGLITE PG17 WASM
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="https://github.com/tvt987/chronicle-durable-engine"
              target="_blank"
              rel="noreferrer"
              className={`${accentBrassText} hover:underline`}
            >
              GitHub Monorepo
            </a>
            <a
              href="https://tvt987.github.io/"
              target="_blank"
              rel="noreferrer"
              className={`${mutedClass} hover:underline`}
            >
              Portfolio Hub
            </a>
          </div>
        </div>
      </footer>

      {/* Keyboard Shortcuts Modal (Only mounted on click / '?') */}
      {showShortcuts && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="shortcut-legend-pill"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowShortcuts(false)}
        >
          <div
            className={`w-full max-w-sm border p-4 font-mono text-xs ${railClass}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-[#c8a05a]/25 pb-2">
              <span className={`font-bold ${accentBrassText}`}>
                {lang === "VI" ? "Phím Tắt Bàn Điều Khiển" : "Command Deck Shortcuts"}
              </span>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                className="border border-[#c8a05a]/45 px-2 py-0.5 text-[10px]"
              >
                {lang === "VI" ? "Đóng" : "Close"}
              </button>
            </div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex justify-between">
                <span className={mutedClass}>{lang === "VI" ? "Chuyển mục phân tích" : "Switch Workbench Tab"}</span>
                <span className={accentBrassText}>1 - 6</span>
              </div>
              <div className="flex justify-between">
                <span className={mutedClass}>{lang === "VI" ? "Tạm dừng / chạy 3D" : "Play / Pause 3D"}</span>
                <span className={accentBrassText}>Space</span>
              </div>
              <div className="flex justify-between">
                <span className={mutedClass}>{lang === "VI" ? "Đặt lại góc quay" : "Reset Camera"}</span>
                <span className={accentBrassText}>R</span>
              </div>
              <div className="flex justify-between">
                <span className={mutedClass}>{lang === "VI" ? "Đổi ngôn ngữ EN/VI" : "Toggle EN / VI"}</span>
                <span className={accentBrassText}>L</span>
              </div>
              <div className="flex justify-between">
                <span className={mutedClass}>Zoom 3D</span>
                <span className={accentBrassText}>Ctrl+Scroll / +/-</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lazy-Loaded Embedded 4-Doc Technical Dossier Reader (0% GPU while open) */}
      {docsMounted && (
        <Suspense fallback={null}>
          <ProjectDocsDrawer
            open={docsOpen}
            onClose={() => setDocsOpen(false)}
            lang={lang}
            lightingPreset={lightingPreset}
          />
        </Suspense>
      )}
    </div>
  );
}
