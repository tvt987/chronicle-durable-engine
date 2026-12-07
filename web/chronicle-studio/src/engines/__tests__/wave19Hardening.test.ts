import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CHRONICLE_TOUR_STOPS,
  ChronicleGuidedTour,
  interpolateCameraPoseC2,
  shortestAngleDelta,
  smootherstepC2,
  type ChronicleCameraPose,
} from '../chronicleGuidedTour';
import { ChronicleAudioFoley } from '../chronicleAudioFoley';
import {
  detectRenderTier,
  getRecommendedShadowMapSize,
  isIntegratedGpuRenderer,
  shouldEnablePostProcessing,
  type RenderTierProfile,
} from '../../graphics/studioStageRuntime';
import { computeChronicleVaultCutaway } from '../../graphics/chronicleVaultScene';

const STUDIO_ROOT = process.cwd();
const SRC_DIR = resolve(STUDIO_ROOT, 'src');

function listProductionFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === '__tests__') continue;
      out.push(...listProductionFiles(full));
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx') || entry.endsWith('.css')) {
      out.push(full);
    }
  }
  return out;
}

function createMockAudioContext() {
  let state: AudioContextState = 'running';
  const createdOscillators: Array<{
    type: OscillatorType;
    started: boolean;
    stopped: boolean;
  }> = [];
  const createdBufferSources: Array<{ started: boolean }> = [];
  const suspendSpy = vi.fn(async () => {
    state = 'suspended';
  });
  const resumeSpy = vi.fn(async () => {
    state = 'running';
  });
  const closeSpy = vi.fn(async () => {
    state = 'closed';
  });

  const makeAudioParam = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const mockCtx = {
    get state() {
      return state;
    },
    currentTime: 1.0,
    sampleRate: 44100,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    createGain: vi.fn(() => ({
      gain: makeAudioParam(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass' as BiquadFilterType,
      frequency: makeAudioParam(),
      Q: makeAudioParam(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createOscillator: vi.fn(() => {
      const rec = {
        type: 'sine' as OscillatorType,
        started: false,
        stopped: false,
      };
      createdOscillators.push(rec);
      return {
        get type() {
          return rec.type;
        },
        set type(v: OscillatorType) {
          rec.type = v;
        },
        frequency: makeAudioParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(() => {
          rec.started = true;
        }),
        stop: vi.fn(() => {
          rec.stopped = true;
        }),
      };
    }),
    createBuffer: vi.fn((_ch: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    })),
    createBufferSource: vi.fn(() => {
      const rec = { started: false };
      createdBufferSources.push(rec);
      return {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(() => {
          rec.started = true;
        }),
      };
    }),
    suspend: suspendSpy,
    resume: resumeSpy,
    close: closeSpy,
  };

  return {
    ctx: mockCtx as unknown as AudioContext,
    createdOscillators,
    createdBufferSources,
    suspendSpy,
    resumeSpy,
    closeSpy,
  };
}

describe('Wave 19G: Zero-Lag Bundle Hygiene, Shadow Downscaling & Concurrent React', () => {
  it('configures Vite modulePreload.resolveDependencies excluding lazy docs/workbench/postprocessing chunks and pins vite/preload-helper into vendor-react', () => {
    const viteSrc = readFileSync(join(STUDIO_ROOT, 'vite.config.ts'), 'utf8');
    expect(viteSrc).toContain('modulePreload:');
    expect(viteSrc).toContain('resolveDependencies(');
    expect(viteSrc).toContain('ProjectDocsDrawer');
    expect(viteSrc).toContain('workbench-deep');
    expect(viteSrc).toContain('postprocessing');
    expect(viteSrc).toContain('three-postprocessing');
    expect(viteSrc).toContain('vite/preload-helper');
  });

  it('contains zero static EffectComposer/UnrealBloomPass/OutputPass imports, zero PointLights, and zero backdrop-filter', () => {
    const files = listProductionFiles(SRC_DIR);
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      expect(content, `Static EffectComposer import in ${file}`).not.toMatch(
        /import\s+[^;]*EffectComposer/,
      );
      expect(content, `Static UnrealBloomPass import in ${file}`).not.toMatch(
        /import\s+[^;]*UnrealBloomPass/,
      );
      expect(content, `Static OutputPass import in ${file}`).not.toMatch(
        /import\s+[^;]*OutputPass/,
      );
      expect(content, `PointLight found in ${file}`).not.toMatch(/new\s+(?:THREE\.)?PointLight\s*\(/);
      expect(content, `backdrop-filter found in ${file}`).not.toMatch(/backdrop-filter\s*:/i);
      expect(content, `backdrop-blur found in ${file}`).not.toContain('backdrop-blur');
    }
  });

  it('clamps shadow maps <= 1024 on discrete GPU and 512 BasicShadowMap on SwiftShader, and bypasses postprocessing on SwiftShader/iGPU', () => {
    const runtimeSrc = readFileSync(join(SRC_DIR, 'graphics/studioStageRuntime.ts'), 'utf8');
    const sceneSrc = readFileSync(join(SRC_DIR, 'graphics/chronicleVaultScene.ts'), 'utf8');

    expect(runtimeSrc).toContain('THREE.BasicShadowMap');
    expect(runtimeSrc).not.toContain('shadowMapSize: 2048');
    expect(sceneSrc).not.toContain('2048');

    const swProfile = detectRenderTier(null);
    expect(swProfile.tier).toBe('balanced-swiftshader');
    expect(swProfile.shadowMapSize).toBe(512);
    expect(getRecommendedShadowMapSize(swProfile)).toBe(512);
    expect(shouldEnablePostProcessing(swProfile)).toBe(false);

    const igpuProfile: RenderTierProfile = {
      tier: 'high-gpu',
      rendererString: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)',
      vendorString: 'Google Inc. (Intel)',
      maxDpr: 2.0,
      shadowMapSize: 512,
      minFrameIntervalMs: 0,
      shadowAutoUpdate: true,
    };
    expect(isIntegratedGpuRenderer(igpuProfile.rendererString)).toBe(true);
    expect(getRecommendedShadowMapSize(igpuProfile)).toBe(512);
    expect(shouldEnablePostProcessing(igpuProfile)).toBe(false);

    const dgpuProfile: RenderTierProfile = {
      tier: 'high-gpu',
      rendererString: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11)',
      vendorString: 'Google Inc. (NVIDIA)',
      maxDpr: 2.0,
      shadowMapSize: 1024,
      minFrameIntervalMs: 0,
      shadowAutoUpdate: true,
    };
    expect(isIntegratedGpuRenderer(dgpuProfile.rendererString)).toBe(false);
    expect(getRecommendedShadowMapSize(dgpuProfile)).toBe(1024);
    expect(shouldEnablePostProcessing(dgpuProfile)).toBe(true);
  });

  it('uses startTransition and useDeferredValue in App.tsx and DeepWorkbench.tsx and keeps ProjectDocsDrawer lazy on click', () => {
    const appSrc = readFileSync(join(SRC_DIR, 'App.tsx'), 'utf8');
    const wbSrc = readFileSync(join(SRC_DIR, 'components/DeepWorkbench.tsx'), 'utf8');

    expect(appSrc).toContain('useDeferredValue');
    expect(appSrc).toContain('startTransition');
    expect(wbSrc).toContain('useDeferredValue');
    expect(wbSrc).toContain('startTransition');

    const bootTimerSlice = appSrc.slice(
      appSrc.indexOf('const deferId = setTimeout'),
      appSrc.indexOf('return () => clearTimeout(deferId)'),
    );
    expect(bootTimerSlice).not.toContain('setDocsMounted(true)');
  });
});

describe('Wave 19G: 4-Stop Guided Cinematic Camera Tour', () => {
  it('defines 4 bilingual EN/VI stops with zero UI emojis and valid durations', () => {
    expect(CHRONICLE_TOUR_STOPS).toHaveLength(4);
    const emojiRx = /\p{Extended_Pictographic}/u;
    for (const stop of CHRONICLE_TOUR_STOPS) {
      expect(stop.labelEn.trim().length).toBeGreaterThan(4);
      expect(stop.labelVi.trim().length).toBeGreaterThan(4);
      expect(stop.captionEn.trim().length).toBeGreaterThan(10);
      expect(stop.captionVi.trim().length).toBeGreaterThan(10);
      expect(stop.transitionSec).toBeGreaterThan(0.5);
      expect(stop.dwellSec).toBeGreaterThan(1.0);
      expect(emojiRx.test(stop.labelEn)).toBe(false);
      expect(emojiRx.test(stop.labelVi)).toBe(false);
      expect(emojiRx.test(stop.captionEn)).toBe(false);
      expect(emojiRx.test(stop.captionVi)).toBe(false);
    }
  });

  it('computes C2 quintic smootherstep and shortest-angle spherical/target interpolation accurately', () => {
    expect(smootherstepC2(-0.5)).toBe(0);
    expect(smootherstepC2(0)).toBe(0);
    expect(smootherstepC2(0.5)).toBeCloseTo(0.5, 6);
    expect(smootherstepC2(1)).toBe(1);
    expect(smootherstepC2(1.5)).toBe(1);

    expect(smootherstepC2(0.01)).toBeLessThan(0.0001);
    expect(1 - smootherstepC2(0.99)).toBeLessThan(0.0001);

    let prev = -1;
    for (let i = 0; i <= 40; i++) {
      const val = smootherstepC2(i / 40);
      expect(val).toBeGreaterThanOrEqual(prev);
      prev = val;
    }

    expect(shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 5);
    expect(shortestAngleDelta(-Math.PI + 0.1, Math.PI - 0.1)).toBeCloseTo(-0.2, 5);

    const from: ChronicleCameraPose = { yaw: 0, pitch: 0.2, dist: 10, targetX: 0, targetY: 1, targetZ: 0 };
    const to: ChronicleCameraPose = { yaw: 1.0, pitch: 0.6, dist: 18, targetX: 4, targetY: 2, targetZ: -2 };
    const out: ChronicleCameraPose = { ...from };
    interpolateCameraPoseC2(from, to, 0.5, out);
    expect(out.yaw).toBeCloseTo(0.5, 5);
    expect(out.pitch).toBeCloseTo(0.4, 5);
    expect(out.dist).toBeCloseTo(14, 5);
    expect(out.targetX).toBeCloseTo(2, 5);
    expect(out.targetY).toBeCloseTo(1.5, 5);
    expect(out.targetZ).toBeCloseTo(-1, 5);
  });

  it('cycles smoothly through all 4 stops with clamped dt and cancels cleanly on stop()', () => {
    const tour = new ChronicleGuidedTour();
    expect(tour.isActive()).toBe(false);

    const initialPose = CHRONICLE_TOUR_STOPS[3].pose;
    const snap = tour.start(initialPose, 0);
    expect(snap.active).toBe(true);
    expect(snap.stopIndex).toBe(0);
    expect(snap.stage).toBe('gliding');

    const step1 = tour.advance(10.0);
    expect(step1.active).toBe(true);
    expect(step1.stopChanged).toBe(false);
    expect(tour.getSnapshot().stage).toBe('gliding');

    const visited = new Set<number>([tour.getStopIndex()]);
    for (let i = 0; i < 650; i++) {
      const res = tour.advance(0.05);
      if (res.stopChanged) {
        visited.add(tour.getStopIndex());
      }
    }
    expect(Array.from(visited).sort()).toEqual([0, 1, 2, 3]);

    tour.jumpToStop(2, initialPose);
    expect(tour.getStopIndex()).toBe(2);
    tour.nextStop(tour.getPose());
    expect(tour.getStopIndex()).toBe(3);

    const stopped = tour.stop();
    expect(stopped.active).toBe(false);
    expect(stopped.stage).toBe('idle');
    expect(tour.advance(0.05).active).toBe(false);
  });

  it('wires guided tour cancellation on manual drag, wheel zoom, and toolbar pills in ChronicleVaultStage3D.tsx', () => {
    const stageSrc = readFileSync(join(SRC_DIR, 'components/ChronicleVaultStage3D.tsx'), 'utf8');
    expect(stageSrc).toContain('data-testid="guided-tour-btn"');
    expect(stageSrc).toContain('data-testid="audio-foley-btn"');
    expect(stageSrc).toContain('data-testid="guided-tour-bar"');
    expect(stageSrc).toContain('Sound: OFF');
    expect(stageSrc).toContain('Âm Thanh: TẮT');
    expect(stageSrc).toContain('cancelGuidedTour');
  });
});

describe('Wave 19G: Opt-In Procedural Web Audio Vault Foley', () => {
  it('stays muted by default creating zero AudioContext until user opts in, then synthesizes domain cues', () => {
    const mock = createMockAudioContext();
    const factory = vi.fn(() => mock.ctx);
    const foley = new ChronicleAudioFoley({ audioContextFactory: factory });

    expect(foley.isEnabled()).toBe(false);
    expect(foley.isAudible()).toBe(false);
    expect(foley.hasAudioContext()).toBe(false);
    expect(factory).not.toHaveBeenCalled();

    foley.onPhaseTransition('event_replay');
    foley.playCue('checkpoint_commit');
    foley.tick(0.05, 'log_append');
    expect(factory).not.toHaveBeenCalled();

    expect(foley.setEnabled(true)).toBe(true);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(foley.isEnabled()).toBe(true);
    expect(foley.isAudible()).toBe(true);
    expect(foley.hasAudioContext()).toBe(true);

    const oscBefore = mock.createdOscillators.length;
    foley.onPhaseTransition('worker_crash');
    foley.onPhaseTransition('event_replay');
    foley.onPhaseTransition('zero_loss_ok');
    foley.playCue('saga_compensation');
    foley.playCue('tour_waypoint');
    expect(mock.createdOscillators.length).toBeGreaterThan(oscBefore + 6);

    const oscBeforeTicks = mock.createdOscillators.length;
    for (let i = 0; i < 20; i++) {
      foley.tick(0.05, 'log_append');
    }
    expect(mock.createdOscillators.length).toBeGreaterThan(oscBeforeTicks);

    foley.dispose();
  });

  it('auto-silences immediately on tvt:pause-bg-webgl (Docs open), document.hidden, stage pause, and dispose()', () => {
    const mock = createMockAudioContext();
    const foley = new ChronicleAudioFoley({ audioContextFactory: () => mock.ctx });
    foley.setEnabled(true);
    expect(foley.isAudible()).toBe(true);

    window.dispatchEvent(new CustomEvent('tvt:pause-bg-webgl', { detail: { paused: true } }));
    expect(foley.isAudible()).toBe(false);
    expect(foley.getSnapshot().pausedByModal).toBe(true);
    expect(mock.suspendSpy).toHaveBeenCalled();

    window.dispatchEvent(new CustomEvent('tvt:pause-bg-webgl', { detail: { paused: false } }));
    expect(foley.isAudible()).toBe(true);
    expect(mock.resumeSpy).toHaveBeenCalled();

    foley.setDocumentHidden(true);
    expect(foley.isAudible()).toBe(false);
    foley.setDocumentHidden(false);
    expect(foley.isAudible()).toBe(true);

    foley.setStagePaused(true);
    expect(foley.isAudible()).toBe(false);
    foley.setStagePaused(false);
    expect(foley.isAudible()).toBe(true);

    foley.dispose();
    expect(foley.isEnabled()).toBe(false);
    expect(foley.isAudible()).toBe(false);
    expect(foley.hasAudioContext()).toBe(false);
    expect(mock.closeSpy).toHaveBeenCalledTimes(1);
    expect(foley.setEnabled(true)).toBe(false);
  });

  it('falls back safely as a no-op when AudioContext is unavailable', () => {
    const foley = new ChronicleAudioFoley({ audioContextFactory: () => null });
    expect(foley.setEnabled(true)).toBe(false);
    expect(foley.isEnabled()).toBe(false);
    expect(foley.isAudible()).toBe(false);
    expect(() => foley.onPhaseTransition('event_replay')).not.toThrow();
    expect(() => foley.playCue('saga_compensation')).not.toThrow();
    expect(() => foley.tick(0.05, 'log_append')).not.toThrow();
    expect(() => foley.dispose()).not.toThrow();
  });
});

describe('Wave 22: 360-Degree Vault Rear-Wall Cutaway, Pan & Pinch CAD Controls', () => {
  it('hides the 28m rear gallery wall when camera orbits behind z = -4.8 and keeps it visible from front/side/top', () => {
    expect(computeChronicleVaultCutaway(14.0).showRearWall).toBe(true);
    expect(computeChronicleVaultCutaway(0.0).showRearWall).toBe(true);
    expect(computeChronicleVaultCutaway(-4.8).showRearWall).toBe(true);
    expect(computeChronicleVaultCutaway(-5.2).showRearWall).toBe(false);
    expect(computeChronicleVaultCutaway(-16.0).showRearWall).toBe(false);
  });

  it('wires Right/Middle/Shift pan, 2-finger pinch zoom, setPointerCapture, contextmenu guard & touch-none', () => {
    const stageSrc = readFileSync(join(SRC_DIR, 'components/ChronicleVaultStage3D.tsx'), 'utf8');
    const sceneSrc = readFileSync(join(SRC_DIR, 'graphics/chronicleVaultScene.ts'), 'utf8');
    expect(stageSrc).toContain('touch-none');
    expect(stageSrc).toContain('contextmenu');
    expect(stageSrc).toContain('setPointerCapture');
    expect(stageSrc).toContain('lastPinchDist');
    expect(stageSrc).toContain('vaultScene.panBy(');
    expect(sceneSrc).toContain('public panBy(');
    expect(sceneSrc).toContain('computeChronicleVaultCutaway');
  });
});
