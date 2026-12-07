import React, { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { SAGA_STEPS, type StepVisualState, type WorkflowStatus } from '../engines/chronicleEngine';
import {
  CHRONICLE_ACTIVITY_PHASES,
  ChronicleActivityDirector,
  getChroniclePhaseSpec,
  type ChronicleActivityPhaseId,
} from '../engines/chronicleActivityDirector';
import { ChronicleAudioFoley } from '../engines/chronicleAudioFoley';
import { CHRONICLE_TOUR_STOPS, ChronicleGuidedTour } from '../engines/chronicleGuidedTour';
import {
  ChronicleVaultScene,
  type CameraPreset,
  type ChronicleSceneInputState,
  type LightingPreset,
} from '../graphics/chronicleVaultScene';
import {
  StudioStageRuntime,
  getRecommendedShadowMapSize,
} from '../graphics/studioStageRuntime';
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
  const prevWorkflowStatusRef = useRef<WorkflowStatus>(workflowStatus);
  const prevFencingRejectedRef = useRef<boolean>(lastFencingRejected);
  const directorRef = useRef<ChronicleActivityDirector>(
    new ChronicleActivityDirector('log_append', true),
  );
  const tourRef = useRef<ChronicleGuidedTour>(new ChronicleGuidedTour());
  const audioFoleyRef = useRef<ChronicleAudioFoley | null>(null);
  const [activityPhase, setActivityPhase] = useState<ChronicleActivityPhaseId>('log_append');
  const [autoCycle, setAutoCycle] = useState<boolean>(true);
  const [tourActive, setTourActive] = useState<boolean>(false);
  const [tourStopIndex, setTourStopIndex] = useState<number>(0);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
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

  const cancelGuidedTour = useCallback(() => {
    if (!tourRef.current.isActive()) return;
    tourRef.current.stop();
    setTourActive(false);
  }, []);

  const syncTourLinkedPhase = useCallback((stopIndex: number) => {
    const spec = CHRONICLE_TOUR_STOPS[stopIndex];
    if (!spec) return;
    directorRef.current.setPhase(spec.linkedPhase, { pauseAutoCycle: true, snapPose: false });
    vaultSceneRef.current?.setActivityPhase(spec.linkedPhase, false);
    audioFoleyRef.current?.playCue('tour_waypoint', 0.9);
    audioFoleyRef.current?.onPhaseTransition(spec.linkedPhase);
    startTransition(() => {
      setActivityPhase(spec.linkedPhase);
      setAutoCycle(false);
    });
  }, []);

  const handleToggleGuidedTour = useCallback(() => {
    const vs = vaultSceneRef.current;
    if (tourRef.current.isActive()) {
      tourRef.current.stop();
      setTourActive(false);
      return;
    }
    if (!vs) return;
    const snap = tourRef.current.start(vs.getCurrentCameraPose(), 0);
    setTourActive(snap.active);
    setTourStopIndex(snap.stopIndex);
    syncTourLinkedPhase(snap.stopIndex);
  }, [syncTourLinkedPhase]);

  const handleJumpToTourStop = useCallback(
    (stopIndex: number) => {
      const vs = vaultSceneRef.current;
      if (!vs) return;
      const snap = tourRef.current.jumpToStop(stopIndex, vs.getCurrentCameraPose());
      setTourActive(snap.active);
      setTourStopIndex(snap.stopIndex);
      syncTourLinkedPhase(snap.stopIndex);
    },
    [syncTourLinkedPhase],
  );

  const handleToggleSound = useCallback(() => {
    const foley = audioFoleyRef.current;
    if (!foley) return;
    const next = foley.toggle();
    setSoundEnabled(next);
  }, []);

  const handleSelectActivityPhase = (phaseId: ChronicleActivityPhaseId) => {
    directorRef.current.setPhase(phaseId, { pauseAutoCycle: true, snapPose: true });
    vaultSceneRef.current?.setActivityPhase(phaseId, true);
    audioFoleyRef.current?.onPhaseTransition(phaseId);
    startTransition(() => {
      setActivityPhase(phaseId);
      setAutoCycle(false);
    });
  };

  const handleToggleAutoCycle = () => {
    const snap = directorRef.current.toggleAutoCycle();
    setAutoCycle(snap.autoCycle);
  };

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const audioFoley = new ChronicleAudioFoley();
    audioFoleyRef.current = audioFoley;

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
      vaultScene = new ChronicleVaultScene(
        runtime.renderer,
        sceneInputRef.current,
        getRecommendedShadowMapSize(runtime.tierProfile),
      );
      runtime.attachScene(vaultScene.scene, vaultScene.camera, vaultScene.heroAnchor, vaultScene.heroRadius);
    } catch {
      audioFoley.dispose();
      audioFoleyRef.current = null;
      setWebglFailed(true);
      return;
    }

    runtimeRef.current = runtime;
    vaultSceneRef.current = vaultScene;

    const canvas = runtime.renderer.domElement;
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    let dragging = false;
    let dragMode: 'orbit' | 'pan' = 'orbit';
    let activePointerId: number | null = null;
    let movedPx = 0;
    let lastX = 0;
    let lastY = 0;
    let lastTourClockMs = performance.now();
    const activeTouchPointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist: number | null = null;

    const projectAndSyncPin = () => {
      const rect = container.getBoundingClientRect();
      const pins = vaultScene.projectCalloutPins(rect.width || 960, rect.height || 640);
      setActivePin(pins[0] ?? null);
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouchPointers.size === 2) {
          const pts = Array.from(activeTouchPointers.values());
          lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          dragging = false;
          return;
        }
      }
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      dragging = true;
      dragMode = e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey) ? 'pan' : 'orbit';
      activePointerId = e.pointerId;
      movedPx = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.style.cursor = 'grabbing';
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic pointer events
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && activeTouchPointers.has(e.pointerId)) {
        activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouchPointers.size === 2) {
          const pts = Array.from(activeTouchPointers.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          if (lastPinchDist !== null && lastPinchDist > 8 && dist > 8) {
            if (tourRef.current.isActive()) {
              tourRef.current.stop();
              setTourActive(false);
            }
            const factor = Math.max(0.86, Math.min(1.16, lastPinchDist / dist));
            vaultScene.zoomBy(factor);
          }
          lastPinchDist = dist;
          return;
        }
      }
      const rect = canvas.getBoundingClientRect();
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        movedPx += Math.hypot(dx, dy);
        lastX = e.clientX;
        lastY = e.clientY;
        if (movedPx >= 3 && tourRef.current.isActive()) {
          tourRef.current.stop();
          setTourActive(false);
        }
        if (dragMode === 'pan') {
          vaultScene.panBy(dx, dy);
        } else {
          vaultScene.orbitBy(dx, dy);
        }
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
      if (e.pointerType === 'touch') {
        activeTouchPointers.delete(e.pointerId);
        if (activeTouchPointers.size < 2) {
          lastPinchDist = null;
        }
      }
      const wasLeftClick = dragging && dragMode === 'orbit' && movedPx < 6 && e.type === 'pointerup';
      if (activePointerId === e.pointerId) {
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore if already released
        }
        activePointerId = null;
      }
      dragging = false;
      canvas.style.cursor = 'grab';
      if (wasLeftClick) {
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
      if (!dragging) {
        vaultScene.setHoveredStage(null);
      }
    };

    // Rule 12: NEVER preventDefault on bare wheel! Only zoom on Ctrl/Meta/Alt+Wheel!
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        if (tourRef.current.isActive()) {
          tourRef.current.stop();
          setTourActive(false);
        }
        vaultScene.zoomBy(e.deltaY > 0 ? 1.09 : 0.91);
      }
    };

    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    runtime.start((dt, elapsedSec, scratch) => {
      const nowMs = performance.now();
      const rawWallDt = Math.max(0, (nowMs - lastTourClockMs) * 0.001);
      lastTourClockMs = nowMs;

      let tourDrivingCamera = false;
      if (dt > 0 && tourRef.current.isActive()) {
        const maxTourStep = runtime.renderTier === 'balanced-swiftshader' ? 0.24 : 0.05;
        const tourDt =
          runtime.renderTier === 'balanced-swiftshader' ? Math.min(0.24, rawWallDt) : dt;
        const step = tourRef.current.advance(tourDt, maxTourStep);
        if (step.active) {
          tourDrivingCamera = true;
          vaultScene.applyCameraPoseDirect(step.pose);
          if (step.stopChanged) {
            const nextIdx = tourRef.current.getStopIndex();
            const nextStop = CHRONICLE_TOUR_STOPS[nextIdx];
            setTourStopIndex(nextIdx);
            if (nextStop) {
              directorRef.current.setPhase(nextStop.linkedPhase, {
                pauseAutoCycle: true,
                snapPose: false,
              });
              vaultScene.setActivityPhase(nextStop.linkedPhase, false);
              audioFoley.playCue('tour_waypoint', 0.9);
              audioFoley.onPhaseTransition(nextStop.linkedPhase);
              startTransition(() => {
                setActivityPhase(nextStop.linkedPhase);
                setAutoCycle(false);
              });
            }
          }
        }
      }

      if (dt > 0 && directorRef.current.advance(dt)) {
        const nextPhase = directorRef.current.getPhaseId();
        vaultScene.setActivityPhase(nextPhase, false);
        audioFoley.onPhaseTransition(nextPhase);
        startTransition(() => {
          setActivityPhase(nextPhase);
        });
      }

      if (dt > 0) {
        audioFoley.tick(dt, directorRef.current.getPhaseId());
      }

      vaultScene.updateFrame(dt, elapsedSec, scratch, tourDrivingCamera);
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
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      tourRef.current.stop();
      audioFoley.dispose();
      audioFoleyRef.current = null;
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
    const prevWorkflowStatus = prevWorkflowStatusRef.current;
    const prevFencingRejected = prevFencingRejectedRef.current;
    prevLightingRef.current = lightingPreset;
    prevCutawayRef.current = cutawayActive;
    prevWorkflowStatusRef.current = workflowStatus;
    prevFencingRejectedRef.current = lastFencingRejected;

    if (prevWorkflowStatus !== workflowStatus) {
      if (workflowStatus === 'COMPENSATED') {
        audioFoleyRef.current?.playCue('saga_compensation', 1.0);
      } else if (workflowStatus === 'CRASHED') {
        audioFoleyRef.current?.playCue('worker_crash', 1.0);
        directorRef.current.setPhase('worker_crash', { pauseAutoCycle: true, snapPose: false });
        vs.setActivityPhase('worker_crash', false);
        startTransition(() => {
          setActivityPhase('worker_crash');
          setAutoCycle(false);
        });
      } else if (workflowStatus === 'COMPLETED') {
        const nextPhase: ChronicleActivityPhaseId =
          prevWorkflowStatus === 'CRASHED' ? 'event_replay' : 'zero_loss_ok';
        audioFoleyRef.current?.playCue(
          prevWorkflowStatus === 'CRASHED' ? 'replay_shimmer' : 'checkpoint_commit',
          0.95,
        );
        directorRef.current.setPhase(nextPhase, { pauseAutoCycle: true, snapPose: false });
        vs.setActivityPhase(nextPhase, false);
        startTransition(() => {
          setActivityPhase(nextPhase);
          setAutoCycle(false);
        });
      }
    }
    if (!prevFencingRejected && lastFencingRejected) {
      audioFoleyRef.current?.playCue('worker_crash', 0.85);
    }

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
    audioFoleyRef.current?.setStagePaused(paused);
    if (fpsTextRef.current && paused) {
      fpsTextRef.current.textContent = '0 FPS · PAUSED';
    }
  }, [paused]);

  useEffect(() => {
    if (cameraResetTick > 0) {
      cancelGuidedTour();
      vaultSceneRef.current?.resetCamera();
    }
  }, [cameraResetTick, cancelGuidedTour]);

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
      <div ref={hostRef} className="h-full w-full touch-none select-none" />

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
                onClick={() => {
                  cancelGuidedTour();
                  onCameraPresetChange(opt.id);
                }}
                className={`px-1.5 py-1 ${
                  cameraPreset === opt.id && !tourActive
                    ? 'bg-[#10b981] font-bold text-[#071912]'
                    : `${hudMutedClass} hover:text-[#10b981]`
                }`}
              >
                {lang === 'VI' ? opt.vi : opt.en}
              </button>
            ))}
          </div>
        </div>

        {/* Right HUD Controls: Guided Tour + Vault Sound Foley + Cutaway + Zoom (+/-) + FPS Pill */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 font-mono text-[10px]">
          <button
            type="button"
            data-testid="guided-tour-btn"
            aria-pressed={tourActive}
            onClick={handleToggleGuidedTour}
            title={
              lang === 'VI'
                ? 'Khởi chạy hoặc dừng tham quan camera 4 điểm dừng mượt mà'
                : 'Start or stop 4-stop guided cinematic camera tour'
            }
            className={`inline-flex items-center gap-1 whitespace-nowrap border px-1.5 py-1 font-semibold uppercase ${
              tourActive
                ? 'border-cyan-300 bg-cyan-400 text-[#051b24]'
                : `${hudCardClass} hover:border-cyan-400`
            }`}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
              className="h-3 w-3 shrink-0"
            >
              <circle cx="8" cy="8" r="6" />
              <polygon points="10.8,5.2 9.1,9.1 5.2,10.8 6.9,6.9" fill="currentColor" stroke="none" />
            </svg>
            <span>
              {tourActive
                ? `${lang === 'VI' ? 'Tham Quan' : 'Tour'} ${tourStopIndex + 1}/${CHRONICLE_TOUR_STOPS.length}`
                : lang === 'VI'
                  ? 'Tham Quan'
                  : 'Tour'}
            </span>
          </button>

          <button
            type="button"
            data-testid="audio-foley-btn"
            aria-pressed={soundEnabled}
            onClick={handleToggleSound}
            title={
              lang === 'VI'
                ? 'Bật / tắt âm thanh Web Audio hầm dữ liệu Chronicle (mặc định tắt)'
                : 'Toggle procedural Web Audio vault foley (muted by default)'
            }
            className={`inline-flex items-center gap-1 whitespace-nowrap border px-1.5 py-1 font-semibold uppercase ${
              soundEnabled
                ? 'border-[#e0b25c] bg-[#c89e52] text-[#14100d]'
                : `${hudCardClass} hover:border-[#c89e52]`
            }`}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="h-3 w-3 shrink-0"
            >
              <path d="M2.5 6v4h2.8L9 13V3L5.3 6H2.5z" />
              {soundEnabled ? (
                <>
                  <path d="M11.3 5.7a3.3 3.3 0 0 1 0 4.6" />
                  <path d="M13.2 4a5.6 5.6 0 0 1 0 8" />
                </>
              ) : (
                <path d="M11.5 6l3 4m0-4l-3 4" />
              )}
            </svg>
            <span>
              {lang === 'VI'
                ? soundEnabled
                  ? 'Âm Thanh: BẬT'
                  : 'Âm Thanh: TẮT'
                : soundEnabled
                  ? 'Sound: ON'
                  : 'Sound: OFF'}
            </span>
          </button>

          <button
            type="button"
            data-testid="cutaway-toggle-btn"
            onClick={() => {
              cancelGuidedTour();
              onToggleCutaway();
            }}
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
              onClick={() => {
                cancelGuidedTour();
                vaultSceneRef.current?.zoomBy(0.86);
              }}
              className="px-1.5 py-1 font-bold hover:text-[#c89e52]"
            >
              +
            </button>
            <button
              type="button"
              aria-label="Zoom Out"
              title="Zoom Out (Ctrl+Scroll)"
              onClick={() => {
                cancelGuidedTour();
                vaultSceneRef.current?.zoomBy(1.16);
              }}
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

      {/* Docked Bottom HUD Stack: Active Guided Tour Strip + Durable Execution Living Replay Bar + 6-Stage Saga Selector */}
      <div className="pointer-events-auto mt-1.5 space-y-1.5 font-mono text-[10px] sm:absolute sm:bottom-2.5 sm:left-3 sm:right-3 sm:mt-0">
        {tourActive && (
          <div
            data-testid="guided-tour-bar"
            className={`flex flex-wrap items-center justify-between gap-1.5 border px-2 py-1 ${hudCardClass}`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-cyan-400" />
              <span className="shrink-0 font-bold uppercase tracking-wide text-cyan-400">
                {lang === 'VI'
                  ? CHRONICLE_TOUR_STOPS[tourStopIndex].labelVi
                  : CHRONICLE_TOUR_STOPS[tourStopIndex].labelEn}
              </span>
              <span className={`hidden truncate xl:inline ${hudMutedClass}`}>
                ·{' '}
                {lang === 'VI'
                  ? CHRONICLE_TOUR_STOPS[tourStopIndex].captionVi
                  : CHRONICLE_TOUR_STOPS[tourStopIndex].captionEn}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {CHRONICLE_TOUR_STOPS.map((stop) => {
                const isCurrent = stop.index === tourStopIndex;
                return (
                  <button
                    key={stop.id}
                    type="button"
                    data-testid={`tour-stop-${stop.id}`}
                    aria-pressed={isCurrent}
                    onClick={() => handleJumpToTourStop(stop.index)}
                    className={`border px-1.5 py-0.5 whitespace-nowrap ${
                      isCurrent
                        ? 'border-cyan-300 bg-cyan-400 font-bold text-[#051b24]'
                        : `${hudCardClass} hover:border-cyan-400`
                    }`}
                  >
                    {lang === 'VI' ? stop.shortVi : stop.shortEn}
                  </button>
                );
              })}
              <button
                type="button"
                data-testid="guided-tour-stop-btn"
                onClick={cancelGuidedTour}
                className={`border px-1.5 py-0.5 font-semibold uppercase ${hudCardClass} hover:border-rose-400 hover:text-rose-300`}
              >
                {lang === 'VI' ? 'Thoát' : 'Exit'}
              </button>
            </div>
          </div>
        )}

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
                    cancelGuidedTour();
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
