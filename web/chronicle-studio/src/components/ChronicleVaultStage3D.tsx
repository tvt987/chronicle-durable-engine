import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { SAGA_STEPS, type StepVisualState, type WorkflowStatus } from '../engines/chronicleEngine';
import {
  CHRONICLE_ACTIVITY_PHASES,
  ChronicleActivityDirector,
  getChroniclePhaseSpec,
  type ChronicleActivityPhaseId,
} from '../engines/chronicleActivityDirector';
import {
  ChronicleVaultScene,
  type CameraPreset,
  type ChronicleSceneInputState,
  type LightingPreset,
} from '../graphics/chronicleVaultScene';
import { StudioStageRuntime } from '../graphics/studioStageRuntime';
import type { ProjectedCalloutPin } from '../graphics/spatialToolsOverlay';
import type { Lang } from '../i18n/translations';

export interface ChronicleVaultStage3DProps {
  stepStates: Record<string, StepVisualState>;
  workflowStatus: WorkflowStatus;
  hashChainValid: boolean;
  brokenAtSeqId: number | null;
  eventCount: number;
  outboxPending: number;
  outboxDispatched: number;
  fencingEpoch: number;
  zombiesBlocked: number;
  lastFencingRejected: boolean;
  activeTimerSlot: number;
  lightingPreset: LightingPreset;
  onLightingPresetChange: (preset: LightingPreset) => void;
  cameraPreset: CameraPreset;
  onCameraPresetChange: (preset: CameraPreset) => void;
  cutawayActive: boolean;
  onToggleCutaway: () => void;
  selectedStageIndex: number | null;
  onSelectStage: (stageIdx: number | null) => void;
  paused: boolean;
  onTogglePause: () => void;
  cameraResetTick: number;
  lang: Lang;
}

const LIGHTING_OPTIONS: readonly { id: LightingPreset; en: string; vi: string }[] = [
  { id: 'atelier', en: 'Atelier', vi: 'Xưởng' },
  { id: 'daylight', en: 'Noon', vi: 'Ngày' },
  { id: 'obsidian', en: 'Obsidian', vi: 'Hầm' },
];

const CAMERA_OPTIONS: readonly { id: CameraPreset; en: string; vi: string }[] = [
  { id: 'hero', en: 'Hero', vi: 'Cầu' },
  { id: 'vault', en: 'Tape', vi: 'Băng' },
  { id: 'crash', en: 'Step-3', vi: 'Bước 3' },
  { id: 'top', en: 'Top', vi: 'Trên' },
];

const STAGE_DOT_CLASS: Record<StepVisualState, string> = {
  pending: 'bg-slate-500',
  running: 'bg-sky-400',
  committed: 'bg-emerald-400',
  replayed: 'bg-amber-300',
  crashed: 'bg-rose-500',
  faulted: 'bg-rose-500',
  compensated: 'bg-amber-400',
};

export const ChronicleVaultStage3D: React.FC<ChronicleVaultStage3DProps> = (props) => {
  const {
    stepStates,
    workflowStatus,
    hashChainValid,
    brokenAtSeqId,
    eventCount,
    outboxPending,
    outboxDispatched,
    fencingEpoch,
    zombiesBlocked,
    lastFencingRejected,
    activeTimerSlot,
    lightingPreset,
    onLightingPresetChange,
    cameraPreset,
    onCameraPresetChange,
    cutawayActive,
    onToggleCutaway,
    selectedStageIndex,
    onSelectStage,
    paused,
    onTogglePause,
    cameraResetTick,
    lang,
  } = props;

  const hostRef = useRef<HTMLDivElement | null>(null);
  const fpsTextRef = useRef<HTMLSpanElement | null>(null);
  const runtimeRef = useRef<StudioStageRuntime | null>(null);
  const vaultSceneRef = useRef<ChronicleVaultScene | null>(null);
  const calloutCardRef = useRef<HTMLDivElement | null>(null);
  const prevLightingRef = useRef<LightingPreset>(lightingPreset);
  const prevCutawayRef = useRef<boolean>(cutawayActive);
  const directorRef = useRef<ChronicleActivityDirector>(
    new ChronicleActivityDirector('log_append', true),
  );
  const [activityPhase, setActivityPhase] = useState<ChronicleActivityPhaseId>('log_append');
  const [autoCycle, setAutoCycle] = useState<boolean>(true);
  const [webglFailed, setWebglFailed] = useState(false);
  const [activePin, setActivePin] = useState<ProjectedCalloutPin | null>(null);
  const onSelectStageRef = useRef(onSelectStage);
  onSelectStageRef.current = onSelectStage;

  const sceneInputRef = useRef<ChronicleSceneInputState>({
    stepStates,
    workflowStatus,
    hashChainValid,
    brokenAtSeqId,
    eventCount,
    outboxPending,
    outboxDispatched,
    fencingEpoch,
    zombiesBlocked,
    lastFencingRejected,
    activeTimerSlot,
    lightingPreset,
    cameraPreset,
    cutawayActive,
    selectedStageIndex,
    activityPhase,
    lang,
  });
  sceneInputRef.current = {
    stepStates,
    workflowStatus,
    hashChainValid,
    brokenAtSeqId,
    eventCount,
    outboxPending,
    outboxDispatched,
    fencingEpoch,
    zombiesBlocked,
    lastFencingRejected,
    activeTimerSlot,
    lightingPreset,
    cameraPreset,
    cutawayActive,
    selectedStageIndex,
    activityPhase,
    lang,
  };

  const handleSelectActivityPhase = (phaseId: ChronicleActivityPhaseId) => {
    directorRef.current.setPhase(phaseId, { pauseAutoCycle: true, snapPose: true });
    setActivityPhase(phaseId);
    setAutoCycle(false);
    vaultSceneRef.current?.setActivityPhase(phaseId, true);
  };

  const handleToggleAutoCycle = () => {
    const snap = directorRef.current.toggleAutoCycle();
    setAutoCycle(snap.autoCycle);
  };

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let runtime: StudioStageRuntime;
    let vaultScene: ChronicleVaultScene;
    try {
      const tempScene = new THREE.Scene();
      const tempCam = new THREE.PerspectiveCamera(39, 16 / 10, 0.2, 120);
      runtime = new StudioStageRuntime({
        container,
        scene: tempScene,
        camera: tempCam,
        hasRaycast: true,
        swiftshaderMinFrameIntervalMs: 170,
        swiftshaderMaxDpr: 1.0,
        onTelemetryUpdate: (fps, cpuMs, tier) => {
          if (!fpsTextRef.current) return;
          const suffix = tier === 'balanced-swiftshader' ? 'SW' : 'GPU';
          fpsTextRef.current.textContent = `${fps} FPS · ${cpuMs.toFixed(1)}ms | ${suffix}`;
        },
      });
      vaultScene = new ChronicleVaultScene(runtime.renderer, sceneInputRef.current);
      runtime.attachScene(vaultScene.scene, vaultScene.camera, vaultScene.heroAnchor, vaultScene.heroRadius);
    } catch {
      setWebglFailed(true);
      return;
    }

    runtimeRef.current = runtime;
    vaultSceneRef.current = vaultScene;

    const canvas = runtime.renderer.domElement;
    let dragging = false;
    let movedPx = 0;
    let lastX = 0;
    let lastY = 0;

    const projectAndSyncPin = () => {
      const rect = container.getBoundingClientRect();
      const pins = vaultScene.projectCalloutPins(rect.width || 960, rect.height || 640);
      setActivePin(pins[0] ?? null);
    };

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      movedPx = 0;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        movedPx += Math.hypot(dx, dy);
        lastX = e.clientX;
        lastY = e.clientY;
        vaultScene.orbitBy(dx, dy);
        return;
      }
      if (rect.width > 0 && rect.height > 0) {
        const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        const hit = vaultScene.raycastStage(ndcX, ndcY, runtime.scratch);
        vaultScene.setHoveredStage(hit);
        canvas.style.cursor = hit !== null ? 'pointer' : 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (movedPx < 6) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          const hit = vaultScene.raycastStage(ndcX, ndcY, runtime.scratch);
          onSelectStageRef.current(hit);
          projectAndSyncPin();
        }
      }
    };

    const onPointerLeave = () => {
      dragging = false;
      vaultScene.setHoveredStage(null);
    };

    // Rule 12: NEVER preventDefault on bare wheel! Only zoom on Ctrl/Meta/Alt+Wheel!
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        vaultScene.zoomBy(e.deltaY > 0 ? 1.09 : 0.91);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    runtime.start((dt, elapsedSec, scratch) => {
      if (dt > 0 && directorRef.current.advance(dt)) {
        const nextPhase = directorRef.current.getPhaseId();
        vaultScene.setActivityPhase(nextPhase, false);
        setActivityPhase(nextPhase);
      }
      vaultScene.updateFrame(dt, elapsedSec, scratch);
      // Direct DOM transform update for active pin without React setState in rAF (Rule 9!)
      if (calloutCardRef.current) {
        const rect = container.getBoundingClientRect();
        const pins = vaultScene.projectCalloutPins(rect.width || 960, rect.height || 640);
        const p = pins[0];
        if (p) {
          calloutCardRef.current.style.opacity = '1';
          calloutCardRef.current.style.transform = `translate3d(${Math.round(p.cardX)}px, ${Math.round(p.cardY)}px, 0)`;
        } else {
          calloutCardRef.current.style.opacity = '0';
        }
      }
    });

    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      vaultScene.dispose();
      runtime.dispose();
      runtimeRef.current = null;
      vaultSceneRef.current = null;
    };
  }, []);

  // Sync discrete React state transitions into 3D scene outside rAF (zero synchronous render jam!)
  useEffect(() => {
    const rt = runtimeRef.current;
    const vs = vaultSceneRef.current;
    if (!rt || !vs) return;
    const shadowRelevantChanged =
      prevLightingRef.current !== lightingPreset || prevCutawayRef.current !== cutawayActive;
    prevLightingRef.current = lightingPreset;
    prevCutawayRef.current = cutawayActive;

    vs.syncStateToScene(sceneInputRef.current, rt.renderer);
    if (shadowRelevantChanged) {
      rt.invalidateShadows();
    }
    const rect = hostRef.current?.getBoundingClientRect();
    const pins = vs.projectCalloutPins(rect?.width || 960, rect?.height || 640);
    setActivePin(pins[0] ?? null);
  }, [
    stepStates,
    workflowStatus,
    hashChainValid,
    brokenAtSeqId,
    eventCount,
    outboxPending,
    outboxDispatched,
    fencingEpoch,
    zombiesBlocked,
    lastFencingRejected,
    activeTimerSlot,
    lightingPreset,
    cameraPreset,
    cutawayActive,
    selectedStageIndex,
    activityPhase,
    lang,
  ]);

  useEffect(() => {
    runtimeRef.current?.setPaused(paused);
    if (fpsTextRef.current && paused) {
      fpsTextRef.current.textContent = '0 FPS · PAUSED';
    }
  }, [paused]);

  useEffect(() => {
    if (cameraResetTick > 0) {
      vaultSceneRef.current?.resetCamera();
    }
  }, [cameraResetTick]);

  const isDaylight = lightingPreset === 'daylight';
  const hudCardClass = isDaylight
    ? 'border-[#b9aa92] bg-[#f7f3eb]/92 text-[#1f1a16]'
    : 'border-[#c8a05a]/35 bg-[#16120f]/90 text-[#f3ece0]';
  const hudMutedClass = isDaylight ? 'text-[#5b5045]' : 'text-[#b7a994]';
  const activePhaseSpec = getChroniclePhaseSpec(activityPhase);
  const directorTag = lang === 'VI' ? 'TÁI CHẠY SỐNG' : 'LIVING REPLAY';
  const autoCycleLabel =
    lang === 'VI'
      ? autoCycle
        ? 'Tự Động: BẬT'
        : 'Tự Động: TẮT'
      : autoCycle
        ? 'Auto: ON'
        : 'Auto: OFF';
  const autoToggleTitle =
    lang === 'VI'
      ? 'Bật / tắt chu kỳ diễn hoạt 4 pha tự động'
      : 'Toggle automatic 4-phase living world choreography cycle';

  const getPhaseActiveClass = (phaseId: ChronicleActivityPhaseId): string => {
    if (phaseId === 'worker_crash') {
      return 'border-rose-400 bg-rose-500 font-bold text-[#19070a]';
    }
    if (phaseId === 'event_replay') {
      return 'border-cyan-300 bg-cyan-400 font-bold text-[#051b24]';
    }
    if (phaseId === 'zero_loss_ok') {
      return 'border-emerald-300 bg-emerald-400 font-bold text-[#051b12]';
    }
    return 'border-[#e0b25c] bg-[#c89e52] font-bold text-[#14100d]';
  };

  if (webglFailed) {
    return (
      <div className="flex h-[540px] items-center justify-center border border-[#c8a05a]/30 bg-[#191411] font-mono text-xs text-[#cbbba2]">
        [3D STAGE FALLBACK] SAGA BRIDGE: {SAGA_STEPS.join(' -> ')} | {workflowStatus}
      </div>
    );
  }

  return (
    <div className="relative w-full">
      <div
        data-testid="chronicle-hero-stage"
        className={`relative h-[350px] w-full overflow-hidden border sm:h-[585px] lg:h-[600px] ${
          isDaylight ? 'border-[#c4b69f] bg-[#dfe6ee]' : 'border-[#c8a05a]/30 bg-[#191411]'
        }`}
      >
      <div ref={hostRef} className="h-full w-full" />

      {/* Top HUD Ribbon — Zero CSS blur filter (Rule 11), crisp semi-opaque architectural fills */}
      <div className="pointer-events-none absolute left-2.5 right-2.5 top-2.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 font-mono text-[10px] uppercase tracking-wide">
          <span
            data-testid="stage-status-pill"
            className={`hidden border px-1.5 py-1 font-semibold sm:inline-block ${hudCardClass}`}
          >
            {workflowStatus} · {hashChainValid ? 'SHA OK' : 'TAMPER'} · E#{fencingEpoch}
          </span>

          {/* 3 Instant PMREM Lighting Presets */}
          <div className={`inline-flex border ${hudCardClass}`}>
            {LIGHTING_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`lighting-${opt.id}`}
                onClick={() => onLightingPresetChange(opt.id)}
                className={`px-1.5 py-1 ${
                  lightingPreset === opt.id
                    ? 'bg-[#c89e52] font-bold text-[#14100d]'
                    : `${hudMutedClass} hover:text-[#c89e52]`
                }`}
              >
                {lang === 'VI' ? opt.vi : opt.en}
              </button>
            ))}
          </div>

          {/* 4 Camera Framing Presets */}
          <div className={`hidden border lg:inline-flex ${hudCardClass}`}>
            {CAMERA_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`cam-${opt.id}`}
                onClick={() => onCameraPresetChange(opt.id)}
                className={`px-1.5 py-1 ${
                  cameraPreset === opt.id
                    ? 'bg-[#10b981] font-bold text-[#071912]'
                    : `${hudMutedClass} hover:text-[#10b981]`
                }`}
              >
                {lang === 'VI' ? opt.vi : opt.en}
              </button>
            ))}
          </div>
        </div>

        {/* Right HUD Controls: Cutaway + Zoom (+/-) + Single Unified FPS Pill (Rule 14!) */}
        <div className="pointer-events-auto flex items-center gap-1 font-mono text-[10px]">
          <button
            type="button"
            data-testid="cutaway-toggle-btn"
            onClick={onToggleCutaway}
            className={`hidden border px-1.5 py-1 font-semibold uppercase sm:inline-flex ${
              cutawayActive
                ? 'border-[#e0b25c] bg-[#c89e52] text-[#14100d]'
                : `${hudCardClass} hover:border-[#c89e52]`
            }`}
          >
            {lang === 'VI' ? 'Mặt Cắt' : 'Cutaway'}
          </button>

          <div className={`hidden border sm:inline-flex ${hudCardClass}`}>
            <button
              type="button"
              aria-label="Zoom In"
              title="Zoom In (Ctrl+Scroll)"
              onClick={() => vaultSceneRef.current?.zoomBy(0.86)}
              className="px-1.5 py-1 font-bold hover:text-[#c89e52]"
            >
              +
            </button>
            <button
              type="button"
              aria-label="Zoom Out"
              title="Zoom Out (Ctrl+Scroll)"
              onClick={() => vaultSceneRef.current?.zoomBy(1.16)}
              className="border-l border-current/20 px-1.5 py-1 font-bold hover:text-[#c89e52]"
            >
              -
            </button>
          </div>

          <button
            type="button"
            onClick={onTogglePause}
            data-testid="fps-telemetry-pill"
            title="Play / Pause 3D (Space)"
            className={`inline-flex items-center gap-1.5 border px-1.5 py-1 font-semibold ${hudCardClass}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${paused ? 'bg-amber-400' : 'bg-emerald-500'}`}
            />
            <span ref={fpsTextRef}>{paused ? '0 FPS · PAUSED' : '60 FPS · 2.0ms | SW'}</span>
          </button>
        </div>
      </div>

      {/* Hover / Selected Single Precision Callout Pin (Rule 7 dynamic subtitle, zero label soup!) */}
      <div
        ref={calloutCardRef}
        style={{ opacity: activePin ? 1 : 0, willChange: 'transform' }}
        className={`pointer-events-none absolute left-0 top-0 z-10 w-[224px] border px-2.5 py-2 font-mono text-[10px] transition-opacity ${hudCardClass}`}
      >
        {activePin && (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className={`font-bold ${isDaylight ? 'text-[#6e4c0e]' : 'text-[#c89e52]'}`}>
                {activePin.title}
              </span>
              <span className="border border-current/25 px-1 py-0.5 text-[9px] font-semibold">
                {activePin.badge}
              </span>
            </div>
            {activePin.subtitle && (
              <p className={`mt-1 leading-snug ${hudMutedClass}`}>{activePin.subtitle}</p>
            )}
          </>
        )}
      </div>

      </div>

      {/* Docked Bottom HUD Stack: Durable Execution Living Replay Bar + 6-Stage Saga Selector Strip */}
      <div className="pointer-events-auto mt-1.5 space-y-1.5 font-mono text-[10px] sm:absolute sm:bottom-2.5 sm:left-3 sm:right-3 sm:mt-0">
        {/* Wave 18 Interactive Multi-Step Activity Director Bar */}
        <div
          data-testid="living-replay-bar"
          className={`flex flex-wrap items-center justify-between gap-1.5 border px-2 py-1.5 ${hudCardClass}`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: activePhaseSpec.accentHex }}
            />
            <span
              className={`shrink-0 font-bold uppercase tracking-wide ${
                isDaylight ? 'text-[#6e4c0e]' : 'text-[#d4ae64]'
              }`}
            >
              {directorTag}
            </span>
            <span
              data-testid="living-phase-caption"
              className={`hidden truncate xl:inline ${hudMutedClass}`}
            >
              · {lang === 'VI' ? activePhaseSpec.statusVi : activePhaseSpec.statusEn}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {CHRONICLE_ACTIVITY_PHASES.map((phase) => {
              const isActive = phase.id === activityPhase;
              return (
                <button
                  key={phase.id}
                  type="button"
                  data-testid={`living-phase-${phase.id}`}
                  aria-pressed={isActive}
                  onClick={() => handleSelectActivityPhase(phase.id)}
                  className={`inline-flex items-center gap-1 border px-2 py-1 transition-colors ${
                    isActive
                      ? getPhaseActiveClass(phase.id)
                      : `${hudCardClass} hover:border-[#c89e52]`
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: isActive ? '#14100d' : phase.accentHex,
                    }}
                  />
                  <span className="whitespace-nowrap">
                    {lang === 'VI' ? phase.labelVi : phase.labelEn}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              data-testid="living-auto-cycle-btn"
              aria-pressed={autoCycle}
              title={autoToggleTitle}
              onClick={handleToggleAutoCycle}
              className={`inline-flex items-center gap-1 border px-2 py-1 font-semibold uppercase ${
                autoCycle
                  ? isDaylight
                    ? 'border-emerald-700/60 bg-emerald-700/15 text-emerald-950'
                    : 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                  : `${hudCardClass} ${hudMutedClass} hover:border-[#c89e52]`
              }`}
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  autoCycle ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
              <span className="whitespace-nowrap">{autoCycleLabel}</span>
            </button>
          </div>
        </div>

        {/* Interactive 6-Stage Saga Selector Strip */}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
          {SAGA_STEPS.map((step, idx) => {
            const st = stepStates[step] ?? 'pending';
            const isSelected = selectedStageIndex === idx;
            return (
              <button
                key={step}
                type="button"
                data-testid={`stage-chip-${idx + 1}`}
                onClick={() => {
                  onSelectStage(isSelected ? null : idx);
                  if (idx === 2 && !isSelected) {
                    onCameraPresetChange('crash');
                  }
                }}
                className={`flex items-center justify-center gap-1.5 border px-1.5 py-1.5 ${
                  isSelected
                    ? 'border-[#c89e52] bg-[#c89e52] font-bold text-[#14100d]'
                    : `${hudCardClass} hover:border-[#c89e52]`
                }`}
              >
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STAGE_DOT_CLASS[st]}`} />
                <span className="whitespace-nowrap">
                  0{idx + 1} {step}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ChronicleVaultStage3D;
