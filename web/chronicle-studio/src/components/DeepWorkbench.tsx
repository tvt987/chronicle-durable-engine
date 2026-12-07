import React, { startTransition, useDeferredValue, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type {
  LedgerAccount,
  OutboxRecord,
  StampedeMetrics,
  WorkflowEventRecord,
} from '../engines/chronicleEngine';
import {
  computeDecorrelatedJitterSchedule,
  computeReplayStateProjection,
  evaluateIdempotencyFenceSequence,
  evaluateWorkflowDeterminism,
} from '../engines/durableParityEngine';
import type { SqlQueryOutput } from '../engines/pgliteEngine';
import type {
  FencingGuardResult,
  MisfirePolicy,
  TimerScheduleReplayResult,
} from '../engines/timersFencingEngine';
import type { LightingPreset } from '../graphics/chronicleVaultScene';
import { TRANSLATIONS, type Lang } from '../i18n/translations';
import PgliteWorkbenchTab from './tabs/PgliteWorkbenchTab';
import HybridCacheLabTab from './tabs/HybridCacheLabTab';
import TimersFencingTab from './tabs/TimersFencingTab';
import ArchitectureAdrTab from './tabs/ArchitectureAdrTab';

export type WorkbenchSection =
  | 'EVENTS'
  | 'PGLITE'
  | 'TIMERS_FENCING'
  | 'PARITY_LAB'
  | 'HYBRIDCACHE'
  | 'ADR';

export interface DeepWorkbenchProps {
  lang: Lang;
  lightingPreset: LightingPreset;
  activeSection: WorkbenchSection;
  onSectionChange: (s: WorkbenchSection) => void;
  events: WorkflowEventRecord[];
  outbox: OutboxRecord[];
  accounts: LedgerAccount[];
  hashChainValid: boolean;
  brokenAtSeqId: number | null;
  workflowId: string;
  workflowStatus: string;
  sideEffectCount: number;
  onDispatchOutbox: (failBroker: boolean) => void;
  onTamperEvent: () => void;
  pgMode: 'IDLE' | 'BOOTING' | 'PGLITE_WASM_POSTGRES_17' | 'FALLBACK_MEMORY';
  sqlText: string;
  setSqlText: (sql: string) => void;
  sqlOutput: SqlQueryOutput | null;
  onBootAndExecuteSql: (queryOverride?: string) => void;
  concurrentReqs: number;
  setConcurrentReqs: (v: number) => void;
  originDbMs: number;
  setOriginDbMs: (v: number) => void;
  stampede: StampedeMetrics;
  cronExpr: string;
  setCronExpr: (v: string) => void;
  misfirePolicy: MisfirePolicy;
  setMisfirePolicy: (p: MisfirePolicy) => void;
  outageMinutes: number;
  setOutageMinutes: (m: number) => void;
  simulateSigkill: boolean;
  setSimulateSigkill: (v: boolean) => void;
  timerResult: TimerScheduleReplayResult | null;
  timerError: string | null;
  onRunTimerReplay: (freshWindow: boolean) => void;
  partitionKey: string;
  fencingResult: FencingGuardResult | null;
  onAcquireApac: () => void;
  onFailoverUsEast: () => void;
  onFireZombieAttack: () => void;
  onValidLeaderCommit: () => void;
  onResetFencing: () => void;
  copiedCto: boolean;
  exportedAudit: boolean;
  onCopyCtoBrief: () => void;
  onExportAuditJson: () => void;
}

const SECTION_TABS: readonly { id: WorkbenchSection; en: string; vi: string }[] = [
  { id: 'EVENTS', en: 'Event Log & Outbox', vi: 'Nhật Ký & Outbox' },
  { id: 'PGLITE', en: 'PGlite PG17 SQL', vi: 'PGlite PG17 SQL' },
  { id: 'TIMERS_FENCING', en: 'Timers & Fencing 409', vi: 'Timer & Rào 409' },
  { id: 'PARITY_LAB', en: 'Determinism & Jitter', vi: 'Xác Định & Jitter' },
  { id: 'HYBRIDCACHE', en: 'HybridCache & AOT', vi: 'HybridCache & AOT' },
  { id: 'ADR', en: 'ADRs & CTO Dossier', vi: 'ADR & Hồ Sơ CTO' },
];

export const DeepWorkbench: React.FC<DeepWorkbenchProps> = (props) => {
  const {
    lang,
    lightingPreset,
    activeSection,
    onSectionChange,
    events,
    outbox,
    accounts,
    hashChainValid,
    brokenAtSeqId,
    workflowId,
    workflowStatus,
    sideEffectCount,
    onDispatchOutbox,
    onTamperEvent,
    pgMode,
    sqlText,
    setSqlText,
    sqlOutput,
    onBootAndExecuteSql,
    concurrentReqs,
    setConcurrentReqs,
    originDbMs,
    setOriginDbMs,
    stampede,
    cronExpr,
    setCronExpr,
    misfirePolicy,
    setMisfirePolicy,
    outageMinutes,
    setOutageMinutes,
    simulateSigkill,
    setSimulateSigkill,
    timerResult,
    timerError,
    onRunTimerReplay,
    partitionKey,
    fencingResult,
    onAcquireApac,
    onFailoverUsEast,
    onFireZombieAttack,
    onValidLeaderCommit,
    onResetFencing,
    copiedCto,
    exportedAudit,
    onCopyCtoBrief,
    onExportAuditJson,
  } = props;

  const t = TRANSLATIONS[lang];
  const [jitterBaseMs, setJitterBaseMs] = useState(100);
  const [jitterCapMs, setJitterCapMs] = useState(10000);
  const [jitterSeed, setJitterSeed] = useState(424242);
  const [patchScenario, setPatchScenario] = useState<'exact' | 'unpatched' | 'patched_v1' | 'retired'>('unpatched');

  const deferredJitterBaseMs = useDeferredValue(jitterBaseMs);
  const deferredJitterCapMs = useDeferredValue(jitterCapMs);
  const deferredJitterSeed = useDeferredValue(jitterSeed);
  const deferredPatchScenario = useDeferredValue(patchScenario);
  const deferredEvents = useDeferredValue(events);

  const jitterSchedule = useMemo(
    () =>
      computeDecorrelatedJitterSchedule(
        deferredJitterBaseMs,
        Math.max(deferredJitterBaseMs, deferredJitterCapMs),
        6,
        deferredJitterSeed,
      ),
    [deferredJitterBaseMs, deferredJitterCapMs, deferredJitterSeed],
  );

  const determinismAudit = useMemo(() => {
    const baseSteps = ['ReserveFunds', 'FraudScore', 'DebitLedger', 'LockInventory', 'PublishOutbox', 'EmitReceipt'];
    if (deferredPatchScenario === 'exact') {
      return evaluateWorkflowDeterminism({
        recordedSteps: baseSteps,
        candidateSteps: baseSteps,
        recordedPatches: {},
        patchDeclarations: [],
      });
    }
    if (deferredPatchScenario === 'unpatched') {
      return evaluateWorkflowDeterminism({
        recordedSteps: baseSteps,
        candidateSteps: ['ReserveFunds', 'FraudScore', 'KycSanctionsCheck', 'DebitLedger', 'LockInventory', 'PublishOutbox', 'EmitReceipt'],
        recordedPatches: {},
        patchDeclarations: [],
      });
    }
    if (deferredPatchScenario === 'patched_v1') {
      return evaluateWorkflowDeterminism({
        recordedSteps: ['ReserveFunds', 'FraudScore', 'KycSanctionsCheck', 'DebitLedger'],
        candidateSteps: ['ReserveFunds', 'FraudScore', 'KycSanctionsCheck', 'DebitLedger', 'LockInventory'],
        recordedPatches: { 'kyc-v2': 1 },
        patchDeclarations: [{ changeId: 'kyc-v2', minSupported: -1, maxSupported: 1 }],
      });
    }
    return evaluateWorkflowDeterminism({
      recordedSteps: ['ReserveFunds', 'FraudScore'],
      candidateSteps: ['ReserveFunds', 'FraudScore'],
      recordedPatches: { 'kyc-v2': 0 },
      patchDeclarations: [{ changeId: 'kyc-v2', minSupported: 1, maxSupported: 2 }],
    });
  }, [deferredPatchScenario]);

  const idempotencyTrace = useMemo(
    () =>
      evaluateIdempotencyFenceSequence([
        {
          tenantId: 'TENANT-CONCUNG',
          idempotencyKey: 'KEY-SETTLE-1001',
          payloadJson: '{"accountId":"ACC-CONCUNG-01","amountCents":450000}',
          nowUnixSeconds: 1764806400,
          ttlSeconds: 300,
        },
        {
          tenantId: 'TENANT-CONCUNG',
          idempotencyKey: 'KEY-SETTLE-1001',
          payloadJson: '{"accountId":"ACC-CONCUNG-01","amountCents":450000}',
          nowUnixSeconds: 1764806445,
          ttlSeconds: 300,
        },
        {
          tenantId: 'TENANT-CONCUNG',
          idempotencyKey: 'KEY-SETTLE-1001',
          payloadJson: '{"accountId":"ACC-CONCUNG-01","amountCents":999000}',
          nowUnixSeconds: 1764806480,
          ttlSeconds: 300,
        },
        {
          tenantId: 'TENANT-CONCUNG',
          idempotencyKey: 'KEY-SETTLE-1001',
          payloadJson: '{"accountId":"ACC-CONCUNG-01","amountCents":999000}',
          nowUnixSeconds: 1764806750,
          ttlSeconds: 300,
        },
      ]),
    [],
  );

  const replayProjection = useMemo(() => {
    const completed = deferredEvents
      .filter((e) => e.eventType === 'ActivityCompleted')
      .map((e) => e.stepName);
    const compensated = deferredEvents
      .filter((e) => e.eventType === 'CompensationCompleted')
      .map((e) => e.stepName);
    const headHash =
      deferredEvents.length > 0 ? deferredEvents[deferredEvents.length - 1].sha256Hash : '0'.repeat(64);
    const acc = accounts[0];
    return computeReplayStateProjection({
      workflowId,
      finalStatus: workflowStatus,
      completedSteps: completed,
      compensatedSteps: compensated,
      balanceCents: acc?.balanceCents ?? 25_000_000,
      reservedCents: acc?.reservedCents ?? 0,
      sideEffectCount,
      headEventHash: headHash,
    });
  }, [deferredEvents, accounts, workflowId, workflowStatus, sideEffectCount]);

  const isDaylight = lightingPreset === 'daylight';
  const surfaceClass = isDaylight
    ? 'border-[#cfc3ae] bg-[#f8f5ee] text-[#1f1a15]'
    : 'border-[#c8a05a]/25 bg-[#16120f] text-[#efe8dc]';
  const subSurfaceClass = isDaylight
    ? 'border-[#d7ccb8] bg-[#efe9dc] text-[#2b231b]'
    : 'border-[#c8a05a]/20 bg-[#110d0b] text-[#e5dccd]';
  const mutedClass = isDaylight ? 'text-[#5b5045]' : 'text-[#aba08e]';

  return (
    <section
      id="chronicle-deep-workbench"
      data-testid="deep-workbench-section"
      className="space-y-4 pt-2"
    >
      <div className={`border p-3 ${surfaceClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
          <div>
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#c89e52]">
              {lang === 'VI'
                ? 'BÀN KỸ THUẬT CHUYÊN SÂU // EVENT STORE · PGLITE PG17 · TIMER · FENCING'
                : 'DEEP ENGINEERING WORKBENCH // EVENT STORE · PGLITE PG17 · TIMERS · FENCING'}
            </h2>
            <p className={`mt-0.5 font-mono text-[11px] ${mutedClass}`}>
              {lang === 'VI'
                ? 'Kiểm chứng trực tiếp chuỗi băm SHA-256, SQL PostgreSQL 17 WASM, bánh xe Timer O(1) và rào chắn Epoch 409.'
                : 'Live verification of SHA-256 hash chains, in-browser PostgreSQL 17 WASM SQL, O(1) Timer Wheel, and 409 Epoch Fencing.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
            <span className={`border px-2 py-1 ${subSurfaceClass}`}>
              REPLAY HASH: <strong className="text-[#c89e52]">{replayProjection.replayStateHash.slice(0, 14)}</strong>
            </span>
            <button
              type="button"
              onClick={onExportAuditJson}
              className="inline-flex items-center gap-1.5 border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-400 hover:bg-emerald-500/25"
            >
              {exportedAudit ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
              {exportedAudit ? t.console.exportedAuditJson : t.console.exportAuditJson}
            </button>
          </div>
        </div>

        <nav
          aria-label="Deep Engineering Workbench Modules"
          className="flex flex-wrap gap-1.5 border-t border-[#c8a05a]/20 pt-2.5 font-mono text-[11px]"
        >
          {SECTION_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-workbench-tab={item.id}
              onClick={() => {
                onSectionChange(item.id);
                if (item.id === 'PGLITE' && pgMode === 'IDLE') {
                  onBootAndExecuteSql();
                }
              }}
              className={`border px-3 py-1.5 font-semibold transition-colors ${
                activeSection === item.id
                  ? 'border-[#c89e52] bg-[#c89e52] text-[#14100d]'
                  : `${subSurfaceClass} hover:border-[#c89e52]`
              }`}
            >
              {lang === 'VI' ? item.vi : item.en}
            </button>
          ))}
        </nav>
      </div>

      {activeSection === 'EVENTS' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className={`border p-4 xl:col-span-8 ${surfaceClass}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#c8a05a]/20 pb-2">
              <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase">
                {hashChainValid ? (
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-rose-400" />
                )}
                <span>{t.saga.eventHistoryHeading}</span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[10px]">
                <span className={mutedClass}>
                  {events.length} {t.saga.eventsUnit}
                </span>
                <button
                  type="button"
                  onClick={onTamperEvent}
                  className="border border-rose-500/50 bg-rose-500/15 px-2 py-1 font-semibold text-rose-400 hover:bg-rose-500/25"
                >
                  {lang === 'VI' ? 'Tiêm Sửa Lén DB' : 'Tamper Payload'}
                </button>
              </div>
            </div>

            {!hashChainValid && (
              <div className="mb-3 border border-rose-500/60 bg-rose-500/15 px-3 py-2 font-mono text-xs text-rose-300">
                {t.hashTamperPrefix}
                {brokenAtSeqId} — SHA-256 chain integrity breach detected!
              </div>
            )}

            <div className="scroll-contain max-h-[340px] overflow-auto">
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead className="sticky top-0 bg-[#1e1814] text-[10px] uppercase text-[#c8a05a]">
                  <tr>
                    <th className="border-b border-[#c8a05a]/25 px-2 py-1.5">{t.saga.colSeq}</th>
                    <th className="border-b border-[#c8a05a]/25 px-2 py-1.5">{t.saga.colWorkflow}</th>
                    <th className="border-b border-[#c8a05a]/25 px-2 py-1.5">{t.saga.colEventType}</th>
                    <th className="border-b border-[#c8a05a]/25 px-2 py-1.5">{t.saga.colStep}</th>
                    <th className="border-b border-[#c8a05a]/25 px-2 py-1.5">{t.saga.colStatus}</th>
                    <th className="border-b border-[#c8a05a]/25 px-2 py-1.5">{t.saga.colSha256}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#c8a05a]/10">
                  {events.slice(-24).reverse().map((ev) => (
                    <tr key={ev.seqId} className="hover:bg-[#c8a05a]/5">
                      <td className="px-2 py-1.5 text-[#c89e52]">#{ev.seqId}</td>
                      <td className="px-2 py-1.5">{ev.workflowId}</td>
                      <td className="px-2 py-1.5">{ev.eventType}</td>
                      <td className="px-2 py-1.5 font-semibold">{ev.stepName}</td>
                      <td className="px-2 py-1.5">
                        <span
                          className={
                            ev.status === 'COMMITTED' || ev.status === 'COMPLETED'
                              ? 'text-emerald-400'
                              : ev.status === 'SIGKILL' || ev.status === 'POISON_FAULT'
                                ? 'text-rose-400'
                                : 'text-amber-400'
                          }
                        >
                          {ev.status}
                        </span>
                      </td>
                      <td className={`px-2 py-1.5 ${mutedClass}`}>{ev.sha256Hash.slice(0, 14)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={`border p-4 xl:col-span-4 ${surfaceClass}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#c8a05a]/20 pb-2">
              <span className="font-mono text-xs font-bold uppercase text-[#c89e52]">
                {t.saga.outboxHeading} ({outbox.length})
              </span>
              <div className="flex gap-1.5 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={() => onDispatchOutbox(false)}
                  className="border border-emerald-500/50 bg-emerald-500/15 px-2 py-1 font-semibold text-emerald-400 hover:bg-emerald-500/25"
                >
                  {t.saga.btnRelayOutbox}
                </button>
                <button
                  type="button"
                  onClick={() => onDispatchOutbox(true)}
                  className="border border-amber-500/50 bg-amber-500/15 px-2 py-1 font-semibold text-amber-400 hover:bg-amber-500/25"
                >
                  DLQ
                </button>
              </div>
            </div>

            <div className="scroll-contain max-h-[340px] space-y-2 overflow-auto font-mono text-[11px]">
              {outbox.length === 0 ? (
                <p className={mutedClass}>{t.saga.noOutboxYet}</p>
              ) : (
                outbox.slice(-12).reverse().map((m) => (
                  <div key={m.messageId} className={`border p-2.5 ${subSurfaceClass}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#c89e52]">{m.topic}</span>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold ${
                          m.state === 'DISPATCHED'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : m.state === 'DEAD_LETTERED'
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-amber-500/20 text-amber-400'
                        }`}
                      >
                        {m.state}
                      </span>
                    </div>
                    <div className={`mt-1 text-[10px] ${mutedClass}`}>
                      {m.messageId} · attempts={m.attempts}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeSection === 'PGLITE' && (
        <div className="space-y-3">
          {pgMode === 'IDLE' && (
            <div className={`flex flex-wrap items-center justify-between gap-3 border p-4 font-mono text-xs ${surfaceClass}`}>
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-emerald-400" />
                <span>
                  {lang === 'VI'
                    ? 'Khởi chạy PostgreSQL 17 WebAssembly (@electric-sql/pglite) theo yêu cầu để chạy EXPLAIN ANALYZE trực tiếp.'
                    : 'Lazy-boot PostgreSQL 17 WebAssembly (@electric-sql/pglite) on demand for live SQL & EXPLAIN ANALYZE.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onBootAndExecuteSql()}
                className="inline-flex items-center gap-1.5 border border-emerald-500/60 bg-emerald-500/20 px-3.5 py-1.5 font-bold text-emerald-300 hover:bg-emerald-500/30"
              >
                <Play className="h-3.5 w-3.5" />
                {lang === 'VI' ? 'Khởi Chạy PG17 WASM' : 'Boot PG17 WASM'}
              </button>
            </div>
          )}
          <PgliteWorkbenchTab
            t={t}
            lang={lang}
            pgMode={pgMode === 'IDLE' ? 'BOOTING' : pgMode}
            sqlText={sqlText}
            setSqlText={setSqlText}
            sqlOutput={sqlOutput}
            onExecuteSql={onBootAndExecuteSql}
          />
        </div>
      )}

      {activeSection === 'TIMERS_FENCING' && (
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
          onRunTimerReplay={onRunTimerReplay}
          partitionKey={partitionKey}
          fencingResult={fencingResult}
          onAcquireApac={onAcquireApac}
          onFailoverUsEast={onFailoverUsEast}
          onFireZombieAttack={onFireZombieAttack}
          onValidLeaderCommit={onValidLeaderCommit}
          onResetFencing={onResetFencing}
          exportedAudit={exportedAudit}
          onExportAuditJson={onExportAuditJson}
        />
      )}

      {activeSection === 'PARITY_LAB' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className={`border p-4 xl:col-span-4 ${surfaceClass}`}>
            <div className="mb-3 border-b border-[#c8a05a]/20 pb-2 font-mono text-xs font-bold uppercase text-[#c89e52]">
              {lang === 'VI' ? 'LỊCH THỬ LẠI DECORRELATED JITTER' : 'DECORRELATED JITTER BACKOFF'}
            </div>
            <div className="mb-3 grid grid-cols-3 gap-2 font-mono text-[10px]">
              <label className="space-y-1">
                <span className={mutedClass}>BASE (MS)</span>
                <input
                  type="number"
                  min={10}
                  max={2000}
                  value={jitterBaseMs}
                  onChange={(e) => setJitterBaseMs(Math.max(10, Number(e.target.value) || 100))}
                  className={`w-full border px-2 py-1 text-xs ${subSurfaceClass}`}
                />
              </label>
              <label className="space-y-1">
                <span className={mutedClass}>CAP (MS)</span>
                <input
                  type="number"
                  min={100}
                  max={60000}
                  value={jitterCapMs}
                  onChange={(e) => setJitterCapMs(Math.max(100, Number(e.target.value) || 10000))}
                  className={`w-full border px-2 py-1 text-xs ${subSurfaceClass}`}
                />
              </label>
              <label className="space-y-1">
                <span className={mutedClass}>SEED</span>
                <input
                  type="number"
                  min={1}
                  value={jitterSeed}
                  onChange={(e) => setJitterSeed(Math.max(1, Number(e.target.value) || 424242))}
                  className={`w-full border px-2 py-1 text-xs ${subSurfaceClass}`}
                />
              </label>
            </div>
            <table className="w-full border-collapse text-left font-mono text-[11px]">
              <thead className="text-[10px] uppercase text-[#c89e52]">
                <tr>
                  <th className="border-b border-[#c8a05a]/20 py-1">TRY</th>
                  <th className="border-b border-[#c8a05a]/20 py-1">CAP</th>
                  <th className="border-b border-[#c8a05a]/20 py-1">SLEEP</th>
                  <th className="border-b border-[#c8a05a]/20 py-1">TOTAL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#c8a05a]/10">
                {jitterSchedule.steps.map((s) => (
                  <tr key={s.attempt}>
                    <td className="py-1 text-[#c89e52]">#{s.attempt}</td>
                    <td className={`py-1 ${mutedClass}`}>{s.upperBoundMs}ms</td>
                    <td className="py-1 font-bold text-emerald-400">{s.delayMs}ms</td>
                    <td className="py-1">{s.cumulativeMs}ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={`border p-4 xl:col-span-4 ${surfaceClass}`}>
            <div className="mb-3 border-b border-[#c8a05a]/20 pb-2 font-mono text-xs font-bold uppercase text-[#c89e52]">
              {lang === 'VI' ? 'PHÁT HIỆN BẤT XÁC ĐỊNH & PATCH VERSION' : 'NON-DETERMINISM & GETVERSION PATCH GUARD'}
            </div>
            <div className="mb-3 grid grid-cols-2 gap-1.5 font-mono text-[10px]">
              {(
                [
                  ['exact', 'Exact Match'],
                  ['unpatched', 'Unpatched Drift'],
                  ['patched_v1', 'GetVersion v1'],
                  ['retired', 'Retired v0'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => startTransition(() => setPatchScenario(id))}
                  className={`border px-2 py-1.5 font-semibold ${
                    patchScenario === id
                      ? 'border-[#c89e52] bg-[#c89e52] text-[#14100d]'
                      : `${subSurfaceClass} hover:border-[#c89e52]`
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div
              className={`border p-3 font-mono text-xs ${
                determinismAudit.compatible
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/50 bg-rose-500/10 text-rose-300'
              }`}
            >
              <div className="font-bold">{determinismAudit.code}</div>
              <div className="mt-1 text-[11px]">Action: {determinismAudit.action}</div>
              {determinismAudit.mismatchIndex >= 0 && (
                <div className="mt-1 text-[11px]">
                  Mismatch @ idx #{determinismAudit.mismatchIndex}: expected{' '}
                  <strong>{determinismAudit.expectedStep}</strong>, got{' '}
                  <strong>{determinismAudit.actualStep}</strong>
                </div>
              )}
              {determinismAudit.resolvedVersion !== null && (
                <div className="mt-1 text-[11px]">
                  Resolved Patch Version: <strong>v{determinismAudit.resolvedVersion}</strong>
                </div>
              )}
            </div>
          </div>

          <div className={`border p-4 xl:col-span-4 ${surfaceClass}`}>
            <div className="mb-3 flex items-center justify-between border-b border-[#c8a05a]/20 pb-2 font-mono text-xs font-bold uppercase text-[#c89e52]">
              <span>{lang === 'VI' ? 'RÀO CHẮN IDEMPOTENCY KEY' : 'IDEMPOTENCY-KEY DEDUP FENCE'}</span>
              <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
            </div>
            <div className="space-y-2 font-mono text-[11px]">
              {idempotencyTrace.map((d, idx) => (
                <div key={idx} className={`border p-2.5 ${subSurfaceClass}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{d.outcome}</span>
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-bold ${
                        d.httpStatus === 201
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : d.httpStatus === 200
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-rose-500/20 text-rose-400'
                      }`}
                    >
                      HTTP {d.httpStatus}
                    </span>
                  </div>
                  <div className={`mt-1 text-[10px] ${mutedClass}`}>
                    sideEffects={d.cumulativeSideEffects} · sha256={d.payloadSha256.slice(0, 12)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeSection === 'HYBRIDCACHE' && (
        <HybridCacheLabTab
          t={t}
          concurrentReqs={concurrentReqs}
          setConcurrentReqs={setConcurrentReqs}
          originDbMs={originDbMs}
          setOriginDbMs={setOriginDbMs}
          stampede={stampede}
        />
      )}

      {activeSection === 'ADR' && (
        <ArchitectureAdrTab
          t={t}
          copiedCto={copiedCto}
          exportedAudit={exportedAudit}
          onCopyCtoBrief={onCopyCtoBrief}
          onExportAuditJson={onExportAuditJson}
        />
      )}
    </section>
  );
};

export default DeepWorkbench;
