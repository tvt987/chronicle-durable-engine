import React, { useMemo } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  FencingGuardResult,
  MisfirePolicy,
  TimerScheduleReplayResult,
} from "../../engines/timersFencingEngine";
import type { TranslationPack } from "../../i18n/translations";

interface TimersFencingTabProps {
  t: TranslationPack;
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
  exportedAudit: boolean;
  onExportAuditJson: () => void;
}

const CRON_PRESETS = ["*/5 * * * *", "*/15 * * * *", "0 * * * *", "0,20,40 * * * *"] as const;

function formatUtcShort(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString().slice(11, 19) + "Z";
}

const TimersFencingTab: React.FC<TimersFencingTabProps> = ({
  t,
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
  exportedAudit,
  onExportAuditJson,
}) => {
  const wheelSlots = timerResult?.wheelSlots ?? 64;

  const slotColorMap = useMemo(() => {
    const map = new Map<number, string>();
    if (!timerResult) return map;
    for (const occ of timerResult.occurrences) {
      if (occ.outcome === "Fired") map.set(occ.wheelSlot, "#10B981");
      else if (occ.outcome === "ReplayedFromCheckpoint") map.set(occ.wheelSlot, "#06B6D4");
      else if (occ.outcome === "SkippedMisfire") map.set(occ.wheelSlot, "#F59E0B");
      else map.set(occ.wheelSlot, "#38BDF8");
    }
    return map;
  }, [timerResult]);

  const handAngleDeg = useMemo(() => {
    if (!timerResult || timerResult.occurrences.length === 0) return 0;
    const lastSlot = timerResult.occurrences[timerResult.occurrences.length - 1].wheelSlot;
    return (lastSlot / wheelSlots) * 360 - 90;
  }, [timerResult, wheelSlots]);

  const timelineEvents = useMemo(() => {
    return (fencingResult?.leaseTimeline ?? []).slice(-8);
  }, [fencingResult]);

  const laneY = (region: string, eventKind: string): number => {
    if (eventKind === "ZOMBIE_COMMIT_BLOCKED" || eventKind === "FENCED_COMMIT_ACCEPTED") return 172;
    if (region === "ap-southeast-1") return 46;
    if (region === "us-east-1") return 90;
    return 132;
  };

  return (
    <div className="space-y-5">
      {/* SECTION A: CROSS-REGION ACTIVE-ACTIVE & FENCING-TOKEN SPLIT-BRAIN GUARD */}
      <section className="border border-white/10 bg-[#0D1117] p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h2 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-rose-300">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {t.timersFencing.fencingSectionTitle}
            </h2>
            <p className="mt-1 font-mono text-[11px] text-slate-400">{t.timersFencing.fencingSectionSub}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
            <span className="border border-white/15 bg-[#080A0D] px-2 py-1 text-slate-300">
              {t.timersFencing.partitionLabel}: <strong className="text-white">{partitionKey}</strong>
            </span>
            <span
              className={`border px-2 py-1 ${
                fencingResult?.quorumSatisfied
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-300"
              }`}
            >
              {t.timersFencing.quorumStatusLabel}:{" "}
              {fencingResult?.quorumSatisfied ? t.timersFencing.quorumVerified : t.timersFencing.quorumPending}
            </span>
          </div>
        </div>

        {/* Live HTTP Fencing Guard Verdict Banner */}
        {fencingResult && (
          <div
            data-testid="fencing-status-banner"
            className={`mb-4 flex flex-wrap items-center justify-between gap-2 border px-3.5 py-2.5 font-mono text-xs ${
              fencingResult.httpStatus === 409
                ? "border-rose-500/60 bg-rose-500/15 text-rose-200"
                : "border-emerald-500/50 bg-emerald-500/10 text-emerald-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {fencingResult.httpStatus === 409 ? (
                <AlertOctagon className="h-4 w-4 shrink-0 text-rose-400" />
              ) : (
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
              )}
              <span className="font-bold">
                {fencingResult.httpStatus === 409
                  ? t.timersFencing.httpRejectedBanner
                  : t.timersFencing.httpAcceptedBanner}
              </span>
            </div>
            <span className="text-[11px] opacity-90">
              submittedEpoch=#{fencingResult.submittedToken} | activeEpoch=#{fencingResult.currentEpoch} | ledgerDelta=$
              {(fencingResult.committedDeltaCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </span>
          </div>
        )}

        {/* Fencing KPIs */}
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="border border-white/10 bg-[#080A0D] p-3 font-mono">
            <div className="text-[10px] uppercase text-slate-400">{t.timersFencing.currentEpochLabel}</div>
            <div className="mt-1 text-xl font-bold text-amber-300">EPOCH #{fencingResult?.currentEpoch ?? 0}</div>
            <div className="text-[10px] text-slate-500">
              Committed HWM: #{fencingResult?.highestCommittedToken ?? 0}
            </div>
          </div>
          <div className="border border-white/10 bg-[#080A0D] p-3 font-mono">
            <div className="text-[10px] uppercase text-slate-400">{t.timersFencing.activeLeaderLabel}</div>
            <div className="mt-1 truncate text-sm font-bold text-cyan-300">
              {fencingResult?.activeLeaderWorkerId ?? "NONE"}
            </div>
            <div className="text-[10px] text-slate-500">{fencingResult?.activeLeaderRegion ?? "unassigned"}</div>
          </div>
          <div className="border border-white/10 bg-[#080A0D] p-3 font-mono">
            <div className="text-[10px] uppercase text-slate-400">{t.timersFencing.zombiesBlockedLabel}</div>
            <div className="mt-1 text-xl font-bold text-rose-400">{fencingResult?.zombieCommitsRejected ?? 0}</div>
            <div className="text-[10px] text-slate-500">409 STALE_FENCING_TOKEN</div>
          </div>
          <div className="border border-white/10 bg-[#080A0D] p-3 font-mono">
            <div className="text-[10px] uppercase text-slate-400">FENCED LEDGER DELTA</div>
            <div className="mt-1 text-xl font-bold text-emerald-400">
              $
              {((fencingResult?.committedDeltaCents ?? 0) / 100).toLocaleString("en-US", {
                minimumFractionDigits: 2,
              })}
            </div>
            <div className="text-[10px] text-slate-500">0 Duplicate Split-Brain Debits</div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Interactive Split-Brain Controls */}
          <div className="space-y-2.5 xl:col-span-5">
            <button
              type="button"
              onClick={onFireZombieAttack}
              data-testid="zombie-attack-btn"
              className="flex w-full items-center justify-between border border-rose-500/70 bg-rose-500/20 px-3.5 py-2.5 text-left font-mono text-xs font-bold text-rose-100 transition hover:bg-rose-500/30"
            >
              <span className="inline-flex items-center gap-2">
                <AlertOctagon className="h-4 w-4 shrink-0 text-rose-300" />
                {t.timersFencing.btnZombieAttack}
              </span>
              <span className="shrink-0 border border-rose-400/50 bg-rose-500/25 px-1.5 py-0.5 text-[10px] text-rose-200">
                409
              </span>
            </button>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={onAcquireApac}
                className="border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-left font-mono text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
              >
                {t.timersFencing.btnAcquireApac}
              </button>
              <button
                type="button"
                onClick={onFailoverUsEast}
                className="border border-amber-500/45 bg-amber-500/10 px-3 py-2 text-left font-mono text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/20"
              >
                {t.timersFencing.btnFailoverUs}
              </button>
              <button
                type="button"
                onClick={onValidLeaderCommit}
                className="border border-emerald-500/45 bg-emerald-500/10 px-3 py-2 text-left font-mono text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
              >
                {t.timersFencing.btnValidCommit}
              </button>
              <button
                type="button"
                onClick={onResetFencing}
                className="inline-flex items-center justify-center gap-1.5 border border-white/15 bg-white/5 px-3 py-2 font-mono text-[11px] text-slate-300 transition hover:border-white/30"
              >
                <RotateCcw className="h-3.5 w-3.5" /> {t.timersFencing.btnResetFencing}
              </button>
            </div>

            {/* Active-Active Replication Vector Matrix */}
            <div className="border border-white/10 bg-[#080A0D] p-3">
              <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-slate-300">
                <Globe className="h-3.5 w-3.5 text-cyan-400" />
                {t.timersFencing.regionMatrixTitle}
              </div>
              <div className="space-y-1.5 font-mono text-[11px]">
                {(fencingResult?.regionReplicationStates ?? []).map((r) => (
                  <div
                    key={r.region}
                    className="flex items-center justify-between border border-white/5 bg-[#0D1117] px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${r.inQuorum ? "bg-emerald-400" : "bg-amber-400"}`}
                      />
                      <span className="text-slate-200">{r.region}</span>
                      <span className="text-[10px] text-slate-500">{r.role}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[10px]">
                      <span className="text-amber-300">EPOCH #{r.replicatedEpoch}</span>
                      <span className="text-slate-400">{r.lagMs}ms</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Custom SVG Cross-Region Lease & Split-Brain Timeline Chart */}
          <div className="border border-white/10 bg-[#080A0D] p-3.5 xl:col-span-7">
            <div className="mb-2 flex items-center justify-between font-mono text-[10px] font-bold uppercase text-slate-300">
              <span>{t.timersFencing.timelineTitle}</span>
              <span className="text-slate-500">{timelineEvents.length} TRACE NODES</span>
            </div>
            <div className="w-full overflow-x-auto">
              <svg
                viewBox="0 0 640 212"
                role="img"
                aria-label="Monotonic Epoch Lease and Split-Brain Defense Timeline"
                className="h-auto w-full min-w-[460px]"
              >
                <rect x="0" y="0" width="640" height="212" fill="#06080B" />
                {/* Swimlanes */}
                {[
                  { y: 46, label: "ap-southeast-1", color: "#38BDF8" },
                  { y: 90, label: "us-east-1", color: "#10B981" },
                  { y: 132, label: "eu-central-1", color: "#A78BFA" },
                  { y: 172, label: "STORAGE GUARD", color: "#F59E0B" },
                ].map((lane) => (
                  <g key={lane.label}>
                    <line x1="115" y1={lane.y} x2="622" y2={lane.y} stroke="#1E293B" strokeDasharray="3 3" />
                    <text
                      x="10"
                      y={lane.y + 4}
                      fill={lane.color}
                      fontSize="10"
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight="600"
                    >
                      {lane.label}
                    </text>
                  </g>
                ))}

                {/* Connecting trajectory polyline */}
                {timelineEvents.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#334155"
                    strokeWidth="1.5"
                    points={timelineEvents
                      .map((ev, idx) => {
                        const x = 136 + (idx * 468) / Math.max(1, timelineEvents.length - 1);
                        const y = laneY(ev.region, ev.eventKind);
                        return `${x.toFixed(1)},${y}`;
                      })
                      .join(" ")}
                  />
                )}

                {/* Event Nodes */}
                {timelineEvents.map((ev, idx) => {
                  const x =
                    timelineEvents.length === 1
                      ? 360
                      : 136 + (idx * 468) / Math.max(1, timelineEvents.length - 1);
                  const y = laneY(ev.region, ev.eventKind);
                  const isBlocked = ev.eventKind === "ZOMBIE_COMMIT_BLOCKED" || ev.outcome.includes("409");
                  const isPause = ev.eventKind === "GC_PAUSE_LEASE_EXPIRED";
                  const isCommit = ev.eventKind === "FENCED_COMMIT_ACCEPTED";
                  const fill = isBlocked
                    ? "#EF4444"
                    : isPause
                      ? "#F59E0B"
                      : isCommit
                        ? "#10B981"
                        : "#06B6D4";
                  const shortLabel = isBlocked
                    ? "409 STALE"
                    : isPause
                      ? "GC PAUSE"
                      : isCommit
                        ? "200 COMMIT"
                        : `E#${ev.epochToken}`;

                  return (
                    <g key={`${ev.timestampUnixMs}-${idx}`}>
                      {isBlocked && (
                        <circle cx={x} cy={y} r="12" fill="#EF4444" fillOpacity="0.18" stroke="#EF4444" strokeWidth="1" />
                      )}
                      <circle cx={x} cy={y} r="6.5" fill={fill} stroke="#080A0D" strokeWidth="2" />
                      <text
                        x={x}
                        y={isBlocked ? y - 16 : y - 12}
                        textAnchor="middle"
                        fill={fill}
                        fontSize="9"
                        fontFamily="IBM Plex Mono, monospace"
                        fontWeight="700"
                      >
                        {shortLabel}
                      </text>
                      <text
                        x={x}
                        y={198}
                        textAnchor="middle"
                        fill="#64748B"
                        fontSize="8.5"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        T+{idx + 1} (E{ev.epochToken})
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            {fencingResult && (
              <p className="mt-2 font-mono text-[11px] text-slate-400">{fencingResult.message}</p>
            )}
          </div>
        </div>
      </section>

      {/* SECTION B: DURABLE TIMER WHEEL & CRON MISFIRE SCHEDULER */}
      <section className="border border-white/10 bg-[#0D1117] p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h2 className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-cyan-300">
              <Clock className="h-4 w-4 shrink-0" />
              {t.timersFencing.timerSectionTitle}
            </h2>
            <p className="mt-1 font-mono text-[11px] text-slate-400">{t.timersFencing.timerSectionSub}</p>
          </div>
          <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
            {CRON_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setCronExpr(preset)}
                className={`border px-2 py-1 transition ${
                  cronExpr === preset
                    ? "border-cyan-400 bg-cyan-500/15 text-cyan-200"
                    : "border-white/15 bg-[#080A0D] text-slate-400 hover:text-white"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Controls + Metrics */}
          <div className="space-y-3.5 xl:col-span-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 font-mono text-[10px] text-slate-400">
                <span>{t.timersFencing.cronExpressionLabel}</span>
                <input
                  value={cronExpr}
                  onChange={(e) => setCronExpr(e.target.value)}
                  className="w-full border border-white/15 bg-[#080A0D] px-2.5 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
              </label>

              <label className="space-y-1 font-mono text-[10px] text-slate-400">
                <span>{t.timersFencing.misfirePolicyLabel}</span>
                <select
                  value={misfirePolicy}
                  onChange={(e) => setMisfirePolicy(e.target.value as MisfirePolicy)}
                  className="w-full border border-white/15 bg-[#080A0D] px-2.5 py-1.5 text-xs text-amber-300 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="SKIP">SKIP (Drop Stale Misfires)</option>
                  <option value="FIRE_ONCE">FIRE_ONCE (Coalesce Burst)</option>
                  <option value="CATCH_UP">CATCH_UP (Fire All Chronologically)</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1.5 font-mono text-xs">
              <div className="flex justify-between text-slate-300">
                <span>{t.timersFencing.outageMinutesLabel}</span>
                <span className="font-bold text-amber-300">{outageMinutes} min</span>
              </div>
              <input
                type="range"
                min={5}
                max={90}
                step={5}
                value={outageMinutes}
                onChange={(e) => setOutageMinutes(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </label>

            <label className="flex cursor-pointer items-center gap-2 font-mono text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={simulateSigkill}
                onChange={(e) => setSimulateSigkill(e.target.checked)}
                className="accent-amber-400"
              />
              <span>{t.timersFencing.sigkillToggleLabel}</span>
            </label>

            {timerError && (
              <div className="border border-rose-500/45 bg-rose-500/10 px-3 py-2 font-mono text-[11px] text-rose-300">
                {timerError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onRunTimerReplay(true)}
                className="inline-flex items-center justify-center gap-1.5 border border-cyan-500/55 bg-cyan-500/15 px-3 py-2 font-mono text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
              >
                <Play className="h-3.5 w-3.5" /> {t.timersFencing.btnRunTimerReplay}
              </button>
              <button
                type="button"
                onClick={() => onRunTimerReplay(false)}
                className="inline-flex items-center justify-center gap-1.5 border border-emerald-500/50 bg-emerald-500/15 px-3 py-2 font-mono text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                <RefreshCw className="h-3.5 w-3.5" /> {t.timersFencing.btnReplayZeroDup}
              </button>
            </div>

            {timerResult && (
              <div className="grid grid-cols-2 gap-2 pt-1 font-mono sm:grid-cols-4">
                <div className="border border-white/10 bg-[#080A0D] p-2.5 text-center">
                  <div className="text-[9px] text-slate-400">{t.timersFencing.metricDue}</div>
                  <div className="mt-0.5 text-base font-bold text-white">{timerResult.dueOccurrencesCount}</div>
                </div>
                <div className="border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-center">
                  <div className="text-[9px] text-emerald-300">{t.timersFencing.metricFired}</div>
                  <div className="mt-0.5 text-base font-bold text-emerald-400">{timerResult.firedCount}</div>
                </div>
                <div className="border border-amber-500/30 bg-amber-500/5 p-2.5 text-center">
                  <div className="text-[9px] text-amber-300">{t.timersFencing.metricSkipped}</div>
                  <div className="mt-0.5 text-base font-bold text-amber-400">{timerResult.skippedCount}</div>
                </div>
                <div className="border border-cyan-500/30 bg-cyan-500/5 p-2.5 text-center">
                  <div className="text-[9px] text-cyan-300">{t.timersFencing.metricDupPrevented}</div>
                  <div className="mt-0.5 text-base font-bold text-cyan-400">{timerResult.duplicateFiresPrevented}</div>
                </div>
              </div>
            )}
          </div>

          {/* Custom 64-Slot SVG Hashed Timing Wheel */}
          <div className="flex flex-col items-center justify-center border border-white/10 bg-[#080A0D] p-3 xl:col-span-3">
            <div className="mb-1 w-full font-mono text-[10px] font-bold uppercase text-slate-300">
              {t.timersFencing.wheelDiagramTitle}
            </div>
            <svg
              viewBox="0 0 280 280"
              role="img"
              aria-label="64-Slot Hashed Timing Wheel"
              className="h-[220px] w-[220px]"
            >
              <circle cx="140" cy="140" r="118" fill="#06080B" stroke="#1E293B" strokeWidth="2" />
              <circle cx="140" cy="140" r="88" fill="none" stroke="#1E293B" strokeDasharray="3 4" />
              {Array.from({ length: wheelSlots }, (_, slot) => {
                const angleRad = ((slot / wheelSlots) * 360 - 90) * (Math.PI / 180);
                const rInner = slot % 8 === 0 ? 94 : 102;
                const rOuter = 114;
                const x1 = 140 + Math.cos(angleRad) * rInner;
                const y1 = 140 + Math.sin(angleRad) * rInner;
                const x2 = 140 + Math.cos(angleRad) * rOuter;
                const y2 = 140 + Math.sin(angleRad) * rOuter;
                const activeColor = slotColorMap.get(slot);
                return (
                  <g key={slot}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={activeColor ?? (slot % 8 === 0 ? "#475569" : "#1E293B")}
                      strokeWidth={activeColor ? 3.4 : slot % 8 === 0 ? 1.8 : 1}
                    />
                    {activeColor && (
                      <circle
                        cx={140 + Math.cos(angleRad) * 82}
                        cy={140 + Math.sin(angleRad) * 82}
                        r="4"
                        fill={activeColor}
                      />
                    )}
                  </g>
                );
              })}

              {/* Wheel sweep hand */}
              <line
                x1="140"
                y1="140"
                x2={140 + Math.cos((handAngleDeg * Math.PI) / 180) * 76}
                y2={140 + Math.sin((handAngleDeg * Math.PI) / 180) * 76}
                stroke="#F59E0B"
                strokeWidth="2"
              />
              <circle cx="140" cy="140" r="40" fill="#0D1117" stroke="#334155" strokeWidth="1.5" />
              <text
                x="140"
                y="134"
                textAnchor="middle"
                fill="#E6E9EF"
                fontSize="12"
                fontFamily="IBM Plex Mono, monospace"
                fontWeight="700"
              >
                {wheelSlots} {t.timersFencing.wheelSlotsLabel}
              </text>
              <text
                x="140"
                y="150"
                textAnchor="middle"
                fill="#F59E0B"
                fontSize="9.5"
                fontFamily="IBM Plex Mono, monospace"
              >
                {misfirePolicy}
              </text>
            </svg>
            <div className="mt-1 flex flex-wrap justify-center gap-2 font-mono text-[9px] text-slate-400">
              <span className="text-emerald-400">FIRED</span>
              <span className="text-amber-400">SKIPPED</span>
              <span className="text-cyan-400">REPLAYED</span>
            </div>
          </div>

          {/* Occurrence Trace Table */}
          <div className="border border-white/10 bg-[#080A0D] p-3 xl:col-span-4">
            <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5 font-mono text-[10px] font-bold uppercase text-slate-300">
              <span>WHEEL OCCURRENCE TRACE</span>
              <span className="text-slate-500">{timerResult?.occurrences.length ?? 0} SLOTS</span>
            </div>
            <div className="max-h-[245px] overflow-auto">
              <table className="w-full border-collapse text-left font-mono text-[10px]">
                <thead className="sticky top-0 bg-[#11161F] text-slate-400">
                  <tr>
                    <th className="border-b border-white/10 px-1.5 py-1">{t.timersFencing.colIdx}</th>
                    <th className="border-b border-white/10 px-1.5 py-1">{t.timersFencing.colScheduledUtc}</th>
                    <th className="border-b border-white/10 px-1.5 py-1">{t.timersFencing.colSlotRound}</th>
                    <th className="border-b border-white/10 px-1.5 py-1">{t.timersFencing.colOutcome}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {(timerResult?.occurrences ?? []).map((occ) => (
                    <tr key={occ.idempotencyKey} className="hover:bg-white/[0.02]">
                      <td className="px-1.5 py-1 text-slate-500">{occ.occurrenceIndex + 1}</td>
                      <td className="px-1.5 py-1 text-slate-200">{formatUtcShort(occ.scheduledUnixSeconds)}</td>
                      <td className="px-1.5 py-1 text-slate-300">
                        S{occ.wheelSlot}/R{occ.wheelRound}
                      </td>
                      <td className="px-1.5 py-1">
                        <span
                          className={
                            occ.outcome === "Fired"
                              ? "text-emerald-400"
                              : occ.outcome === "ReplayedFromCheckpoint"
                                ? "text-cyan-400"
                                : occ.outcome === "SkippedMisfire"
                                  ? "text-amber-300"
                                  : "text-slate-300"
                          }
                        >
                          {occ.outcome}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION C: 1-CLICK SIGNED JSON AUDIT EXPORT */}
      <section className="flex flex-wrap items-center justify-between gap-3 border border-emerald-500/35 bg-emerald-500/5 p-4">
        <div>
          <h3 className="font-mono text-xs font-bold uppercase text-emerald-300">{t.timersFencing.auditExportTitle}</h3>
          <p className="mt-0.5 font-mono text-[11px] text-slate-400">{t.timersFencing.auditExportSub}</p>
        </div>
        <button
          type="button"
          onClick={onExportAuditJson}
          data-testid="export-audit-json-btn"
          className="inline-flex items-center gap-2 border border-emerald-400/60 bg-emerald-500/20 px-4 py-2 font-mono text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/30"
        >
          {exportedAudit ? <CheckCircle2 className="h-4 w-4" /> : <Download className="h-4 w-4" />}
          {exportedAudit ? t.timersFencing.exportedDossier : t.timersFencing.btnExportDossier}
        </button>
      </section>
    </div>
  );
};

export default TimersFencingTab;
