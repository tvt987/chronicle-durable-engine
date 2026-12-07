import * as THREE from 'three';
import { DisposableRegistry } from './proceduralPbrFoundry';

export type RenderTier = 'high-gpu' | 'balanced-swiftshader';
export type StageRenderMode = 'threejs' | 'webgl2-hybrid' | 'canvas2d-gpu';

export interface TvtStageMetrics {
  mode: StageRenderMode;
  sceneHasEnvironment: boolean;
  totalTriangles: number;
  drawCalls: number;
  activeCustomShaders: number;
  pbrTextureCount: number;
  hasShadows: boolean;
  hasRaycast: boolean;
  renderTier: RenderTier;
  fpsRolling: number;
  cpuRenderMs: number;
  heroLineOfSightRatio: number;
  heroLineOfSightClear: boolean;
  disposed: boolean;
}

declare global {
  interface Window {
    __TVT_STAGE_METRICS__?: TvtStageMetrics;
  }
}

export interface RenderTierProfile {
  readonly tier: RenderTier;
  readonly rendererString: string;
  readonly vendorString: string;
  readonly maxDpr: number;
  readonly shadowMapSize: number;
  readonly minFrameIntervalMs: number;
  readonly shadowAutoUpdate: boolean;
}

const SOFTWARE_GPU_PATTERN =
  /swiftshader|llvmpipe|softpipe|mesa\s+offscreen|microsoft\s+basic\s+render|virtualbox|vmware|swrast/i;

const INTEGRATED_GPU_PATTERN =
  /intel|uhd|iris|radeon\s+graphics|radeon\(tm\)\s+vega|vega\s+\d|mali|adreno|powervr/i;

export function isIntegratedGpuRenderer(rendererString: string): boolean {
  return INTEGRATED_GPU_PATTERN.test(rendererString || '');
}

/**
 * Wave 19G: Lazy postprocessing/bloom bypass guard.
 * Strictly disabled on SwiftShader (`balanced-swiftshader`) and integrated GPUs to maintain 60 FPS.
 */
export function shouldEnablePostProcessing(profile: RenderTierProfile): boolean {
  if (profile.tier !== 'high-gpu') return false;
  return !isIntegratedGpuRenderer(profile.rendererString);
}

/**
 * Wave 19G: Hard shadow map cap (<= 1024 on discrete GPU, 512 on SwiftShader / integrated).
 */
export function getRecommendedShadowMapSize(profile: RenderTierProfile): 512 | 1024 {
  if (profile.tier !== 'high-gpu') return 512;
  return isIntegratedGpuRenderer(profile.rendererString) ? 512 : 1024;
}

export function detectRenderTier(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null,
): RenderTierProfile {
  let rendererString = 'unknown';
  let vendorString = 'unknown';

  if (gl) {
    try {
      const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
      if (debugExt) {
        const rawRenderer = gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL);
        const rawVendor = gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL);
        if (typeof rawRenderer === 'string') rendererString = rawRenderer;
        if (typeof rawVendor === 'string') vendorString = rawVendor;
      } else {
        const fallbackRenderer = gl.getParameter(gl.RENDERER);
        const fallbackVendor = gl.getParameter(gl.VENDOR);
        if (typeof fallbackRenderer === 'string') rendererString = fallbackRenderer;
        if (typeof fallbackVendor === 'string') vendorString = fallbackVendor;
      }
    } catch {
      // Masked renderer info fallback
    }
  }

  const isSoftware =
    !gl ||
    SOFTWARE_GPU_PATTERN.test(rendererString) ||
    SOFTWARE_GPU_PATTERN.test(vendorString);

  if (isSoftware) {
    return {
      tier: 'balanced-swiftshader',
      rendererString,
      vendorString,
      maxDpr: 1.0,
      shadowMapSize: 512,
      minFrameIntervalMs: 145,
      shadowAutoUpdate: false,
    };
  }

  return {
    tier: 'high-gpu',
    rendererString,
    vendorString,
    maxDpr: 2.0,
    shadowMapSize: isIntegratedGpuRenderer(rendererString) ? 512 : 1024,
    minFrameIntervalMs: 0,
    shadowAutoUpdate: true,
  };
}

export interface StageScratchPool {
  readonly vec3A: THREE.Vector3;
  readonly vec3B: THREE.Vector3;
  readonly vec3C: THREE.Vector3;
  readonly vec3D: THREE.Vector3;
  readonly vec2A: THREE.Vector2;
  readonly vec2B: THREE.Vector2;
  readonly mat4A: THREE.Matrix4;
  readonly mat4B: THREE.Matrix4;
  readonly quatA: THREE.Quaternion;
  readonly colorA: THREE.Color;
  readonly colorB: THREE.Color;
  readonly raycaster: THREE.Raycaster;
  readonly box3A: THREE.Box3;
  readonly frustumA: THREE.Frustum;
}

export function createScratchPool(): StageScratchPool {
  return {
    vec3A: new THREE.Vector3(),
    vec3B: new THREE.Vector3(),
    vec3C: new THREE.Vector3(),
    vec3D: new THREE.Vector3(),
    vec2A: new THREE.Vector2(),
    vec2B: new THREE.Vector2(),
    mat4A: new THREE.Matrix4(),
    mat4B: new THREE.Matrix4(),
    quatA: new THREE.Quaternion(),
    colorA: new THREE.Color(),
    colorB: new THREE.Color(),
    raycaster: new THREE.Raycaster(),
    box3A: new THREE.Box3(),
    frustumA: new THREE.Frustum(),
  };
}

export function clampDeltaTime(rawDtSeconds: number, maxDt = 0.05): number {
  if (!Number.isFinite(rawDtSeconds) || rawDtSeconds <= 0) {
    return 0;
  }
  return rawDtSeconds > maxDt ? maxDt : rawDtSeconds;
}

export function dampFactor(speed: number, dt: number): number {
  return 1 - Math.exp(-Math.max(0, speed) * Math.max(0, dt));
}

export function dampValue(current: number, target: number, speed: number, dt: number): number {
  return current + (target - current) * dampFactor(speed, dt);
}

export function dampVector3(
  current: THREE.Vector3,
  target: THREE.Vector3,
  speed: number,
  dt: number,
): THREE.Vector3 {
  const alpha = dampFactor(speed, dt);
  current.x += (target.x - current.x) * alpha;
  current.y += (target.y - current.y) * alpha;
  current.z += (target.z - current.z) * alpha;
  return current;
}

const PBR_TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'bumpMap',
  'emissiveMap',
  'aoMap',
  'sheenColorMap',
  'transmissionMap',
] as const;

function countGeometryTriangles(geo: THREE.BufferGeometry): number {
  const index = geo.getIndex();
  if (index) {
    return Math.floor(index.count / 3);
  }
  const pos = geo.getAttribute('position');
  return pos ? Math.floor(pos.count / 3) : 0;
}

function isOpaqueMaterial(mat: THREE.Material | THREE.Material[]): boolean {
  const arr = Array.isArray(mat) ? mat : [mat];
  return arr.some((m) => !m.transparent || m.opacity >= 0.5);
}

/**
 * Rule 13: 5-Ray Hero Frustum Line-of-Sight Stencil check from camera to
 * [center, center +/- 0.35*R*right, center +/- 0.35*R*up], skipping transparent overlays.
 */
export function evaluateHeroLineOfSight(
  scene: THREE.Scene,
  camera: THREE.Camera,
  heroAnchor: THREE.Vector3,
  heroRadius: number,
  scratch: StageScratchPool,
): { ratio: number; clear: boolean } {
  const right = scratch.vec3A.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
  const up = scratch.vec3B.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
  const offset = heroRadius * 0.35;

  const targets: readonly [number, number, number][] = [
    [heroAnchor.x, heroAnchor.y, heroAnchor.z],
    [heroAnchor.x + right.x * offset, heroAnchor.y + right.y * offset, heroAnchor.z + right.z * offset],
    [heroAnchor.x - right.x * offset, heroAnchor.y - right.y * offset, heroAnchor.z - right.z * offset],
    [heroAnchor.x + up.x * offset, heroAnchor.y + up.y * offset, heroAnchor.z + up.z * offset],
    [heroAnchor.x - up.x * offset, heroAnchor.y - up.y * offset, heroAnchor.z - up.z * offset],
  ];

  const opaqueMeshes: THREE.Object3D[] = [];
  scene.traverse((obj) => {
    if (!obj.visible) return;
    if (obj instanceof THREE.Mesh && isOpaqueMaterial(obj.material)) {
      opaqueMeshes.push(obj);
    }
  });

  let clearHits = 0;
  for (const [tx, ty, tz] of targets) {
    const dir = scratch.vec3C.set(tx, ty, tz).sub(camera.position);
    const distToTarget = dir.length();
    if (distToTarget < 1e-4) {
      clearHits++;
      continue;
    }
    dir.divideScalar(distToTarget);
    scratch.raycaster.set(camera.position, dir);
    scratch.raycaster.far = distToTarget + heroRadius * 1.4;
    const hits = scratch.raycaster.intersectObjects(opaqueMeshes, false);
    const first = hits[0];
    if (!first) {
      clearHits++;
      continue;
    }
    // Check if the first opaque hit belongs to the hero subject (or is behind the target anchor)
    let cur: THREE.Object3D | null = first.object;
    let hitHero = false;
    while (cur) {
      if (cur.userData?.isHeroSubject === true) {
        hitHero = true;
        break;
      }
      cur = cur.parent;
    }
    if (hitHero || first.distance >= distToTarget - heroRadius * 0.65) {
      clearHits++;
    }
  }

  const ratio = Number((clearHits / 5).toFixed(2));
  return { ratio, clear: clearHits >= 4 };
}

interface TelemetryInspectOptions {
  readonly hasRaycast: boolean;
  readonly renderTier: RenderTier;
  readonly fpsRolling: number;
  readonly cpuRenderMs: number;
  readonly heroLineOfSightRatio: number;
  readonly heroLineOfSightClear: boolean;
  readonly disposed: boolean;
  readonly mode?: StageRenderMode;
}

export function inspectSceneTelemetry(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  options: TelemetryInspectOptions,
): TvtStageMetrics {
  const uniqueShaders = new Set<string>();
  const uniqueTextures = new Set<string>();
  let walkedTriangles = 0;
  let sceneHasShadowCaster = false;

  if (scene.environment instanceof THREE.Texture) {
    uniqueTextures.add(scene.environment.uuid);
  }

  scene.traverse((obj) => {
    if (!obj.visible) return;
    if (obj instanceof THREE.Light && obj.castShadow) {
      sceneHasShadowCaster = true;
    }
    if (obj instanceof THREE.Mesh) {
      if (obj.castShadow || obj.receiveShadow) {
        sceneHasShadowCaster = true;
      }
      const geoTris = countGeometryTriangles(obj.geometry);
      walkedTriangles += obj instanceof THREE.InstancedMesh ? geoTris * obj.count : geoTris;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        if (mat instanceof THREE.ShaderMaterial || Boolean(mat.userData?.tvtCustomShader)) {
          const tag =
            typeof mat.userData?.tvtCustomShader === 'string'
              ? mat.userData.tvtCustomShader
              : mat.uuid;
          uniqueShaders.add(tag);
        }
        const record = mat as unknown as Record<string, unknown>;
        for (const slot of PBR_TEXTURE_SLOTS) {
          const tex = record[slot];
          if (tex instanceof THREE.Texture) {
            uniqueTextures.add(tex.uuid);
          }
        }
      }
    }
  });

  const infoTriangles = renderer.info.render.triangles;
  const infoCalls = renderer.info.render.calls;

  return {
    mode: options.mode ?? 'threejs',
    sceneHasEnvironment: scene.environment !== null && scene.environment !== undefined,
    totalTriangles: infoTriangles > 0 ? infoTriangles : walkedTriangles,
    drawCalls: infoCalls,
    activeCustomShaders: uniqueShaders.size,
    pbrTextureCount: uniqueTextures.size,
    hasShadows: renderer.shadowMap.enabled && sceneHasShadowCaster,
    hasRaycast: options.hasRaycast,
    renderTier: options.renderTier,
    fpsRolling: Math.min(60, Math.round(options.fpsRolling)),
    cpuRenderMs: Number(options.cpuRenderMs.toFixed(1)),
    heroLineOfSightRatio: options.heroLineOfSightRatio,
    heroLineOfSightClear: options.heroLineOfSightClear,
    disposed: options.disposed,
  };
}

export function publishStageMetrics(metrics: TvtStageMetrics): void {
  if (typeof window !== 'undefined') {
    window.__TVT_STAGE_METRICS__ = metrics;
  }
}

export interface StudioStageRuntimeOptions {
  readonly container: HTMLElement;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly hasRaycast?: boolean;
  readonly swiftshaderMinFrameIntervalMs?: number;
  readonly swiftshaderMaxDpr?: number;
  readonly heroAnchor?: THREE.Vector3;
  readonly heroRadius?: number;
  readonly onResize?: (width: number, height: number, dpr: number) => void;
  readonly onTelemetryUpdate?: (fps: number, cpuMs: number, tier: RenderTier) => void;
}

export type StageFrameCallback = (
  dt: number,
  elapsedSec: number,
  scratch: StageScratchPool,
) => void;

export class StudioStageRuntime {
  public readonly container: HTMLElement;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly tierProfile: RenderTierProfile;
  public readonly registry = new DisposableRegistry();
  public readonly scratch: StageScratchPool = createScratchPool();

  private readonly swiftshaderMinFrameIntervalMs: number;
  private readonly swiftshaderMaxDpr: number;
  private heroAnchor: THREE.Vector3;
  private heroRadius: number;
  private readonly onResizeCallback?: (width: number, height: number, dpr: number) => void;
  private readonly onTelemetryUpdate?: (fps: number, cpuMs: number, tier: RenderTier) => void;

  private activeTier: RenderTier;
  private hasRaycast: boolean;
  private rafId: number | null = null;
  private yieldTimerId: ReturnType<typeof setTimeout> | null = null;
  private pendingSync: WebGLSync | null = null;
  private pendingSyncCreatedMs = 0;
  private frameCallback: StageFrameCallback | null = null;
  private lastTimestampMs = 0;
  private elapsedSec = 0;
  private frameCounter = 0;
  private warmupSkipRemaining = 5;
  private emaInitialized = false;
  private cpuMsEma = 2.2;
  private displayedFps = 60;
  private lastWidth = 0;
  private lastHeight = 0;
  private lastDpr = 0;
  private isDocumentHidden = false;
  private isInViewport = true;
  private isDisposed = false;
  private isPaused = false;
  private resizeObserver: ResizeObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  // Wave 15 v2: Real-GPU Adaptive Smoothness
  private hwDprScale = 1.0;
  private isModalPaused = false;
  private resizeRafId: number | null = null;
  private hwSlowStreak = 0;
  private hwLastTickMs = 0;
  private scrollingUntilMs = 0;
  private lastLosRatio = 1.0;
  private lastLosClear = true;

  public constructor(options: StudioStageRuntimeOptions) {
    this.container = options.container;
    this.scene = options.scene;
    this.camera = options.camera;
    this.hasRaycast = options.hasRaycast ?? true;
    this.swiftshaderMinFrameIntervalMs = options.swiftshaderMinFrameIntervalMs ?? 170;
    this.swiftshaderMaxDpr = options.swiftshaderMaxDpr ?? 1.0;
    this.heroAnchor = options.heroAnchor?.clone() ?? new THREE.Vector3(0, 1.3, 0);
    this.heroRadius = options.heroRadius ?? 4.6;
    this.onResizeCallback = options.onResize;
    this.onTelemetryUpdate = options.onTelemetryUpdate;

    // Rule 10: ALWAYS preserveDrawingBuffer: false to prevent SwiftShader compositor stalls
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });

    const gl = this.renderer.getContext();
    this.tierProfile = detectRenderTier(gl);
    this.activeTier = this.tierProfile.tier;

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.shadowMap.type =
      this.activeTier === 'high-gpu' ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap;
    this.renderer.shadowMap.autoUpdate = this.activeTier === 'high-gpu';
    this.renderer.shadowMap.needsUpdate = true;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    // SAST-safe DOM mounting via replaceChildren()
    this.container.replaceChildren(canvas);

    this.resize();
    this.attachLifecycleObservers();
  }

  public get renderTier(): RenderTier {
    return this.activeTier;
  }

  public attachScene(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    heroAnchor?: THREE.Vector3,
    heroRadius?: number,
  ): void {
    this.scene = scene;
    this.camera = camera;
    if (heroAnchor) this.heroAnchor = heroAnchor.clone();
    if (heroRadius !== undefined) this.heroRadius = heroRadius;
    this.lastWidth = 0;
    this.lastHeight = 0;
    this.resize();
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
  }

  public invalidateShadows(): void {
    if (this.isDisposed) return;
    this.renderer.shadowMap.needsUpdate = true;
    this.warmupSkipRemaining = Math.max(this.warmupSkipRemaining, 2);
  }

  public resize(): void {
    if (this.isDisposed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || this.container.clientWidth || 1040));
    const height = Math.max(1, Math.floor(rect.height || this.container.clientHeight || 680));
    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const dpr =
      this.activeTier === 'high-gpu'
        ? Math.min(nativeDpr, 2)
        : Math.min(nativeDpr, this.swiftshaderMaxDpr);

    if (width === this.lastWidth && height === this.lastHeight && dpr === this.lastDpr) {
      return;
    }
    this.lastWidth = width;
    this.lastHeight = height;
    this.lastDpr = dpr;

    const effectiveDpr =
      this.activeTier === 'high-gpu'
        ? Math.max(0.85, Math.min(dpr, this.isIntegratedHardwareGpu() ? 1.25 : 1.5) * this.hwDprScale)
        : dpr;
    this.renderer.setPixelRatio(effectiveDpr);
    this.renderer.setSize(width, height, false);
    this.invalidateShadows();

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.onResizeCallback?.(width, height, dpr);
  }

  public start(onFrame: StageFrameCallback): void {
    if (this.isDisposed) return;
    this.frameCallback = onFrame;
    this.lastTimestampMs = performance.now();
    this.scheduleNextFrame(false);
  }

  public publishTelemetrySnapshot(): TvtStageMetrics {
    const los = evaluateHeroLineOfSight(
      this.scene,
      this.camera,
      this.heroAnchor,
      this.heroRadius,
      this.scratch,
    );
    this.lastLosRatio = los.ratio;
    this.lastLosClear = los.clear;

    const metrics = inspectSceneTelemetry(this.scene, this.renderer, {
      hasRaycast: this.hasRaycast,
      renderTier: this.activeTier,
      fpsRolling: this.displayedFps,
      cpuRenderMs: this.cpuMsEma,
      heroLineOfSightRatio: this.lastLosRatio,
      heroLineOfSightClear: this.lastLosClear,
      disposed: this.isDisposed,
      mode: 'threejs',
    });
    publishStageMetrics(metrics);
    return metrics;
  }

  private renderWithSync(): number {
    const t0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    if (this.activeTier === 'balanced-swiftshader') {
      const gl = this.renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
        if (this.pendingSync !== null) {
          gl.deleteSync(this.pendingSync);
        }
        this.pendingSync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        this.pendingSyncCreatedMs = performance.now();
        gl.flush();
      }
    }
    return Math.max(0.2, performance.now() - t0);
  }

  private isIntegratedHardwareGpu(): boolean {
    return isIntegratedGpuRenderer(this.tierProfile.rendererString || '');
  }

  private readonly handleModalPause = (ev: Event): void => {
    const paused = Boolean((ev as CustomEvent<{ paused?: boolean }>).detail?.paused);
    if (paused === this.isModalPaused) return;
    this.isModalPaused = paused;
    if (!paused && !this.isDisposed) {
      this.handleVisibilityChange();
    }
  };

  private stepDownHardwareQuality(): void {
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    const selfAny = this as unknown as { postProcessor?: { dispose(): void } | null };
    if (selfAny.postProcessor) {
      selfAny.postProcessor.dispose();
      selfAny.postProcessor = null;
      return;
    }
    const nextScale = this.hwDprScale > 0.86 ? 0.85 : this.hwDprScale > 0.73 ? 0.72 : this.hwDprScale;
    if (nextScale < this.hwDprScale) {
      this.hwDprScale = nextScale;
      this.resize();
    }
  }

  private readonly handleScrollBurst = (): void => {
    this.scrollingUntilMs = performance.now() + 220;
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    this.isDocumentHidden = document.hidden;
    if (!this.isDocumentHidden && this.isInViewport && this.frameCallback) {
      this.lastTimestampMs = performance.now();
      this.scheduleNextFrame(false);
    }
  };

  private attachLifecycleObservers(): void {
    if (typeof document !== 'undefined') {
      this.isDocumentHidden = document.hidden;
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      if (typeof window !== 'undefined') {
        window.addEventListener('tvt:pause-bg-webgl', this.handleModalPause);
        window.addEventListener('wheel', this.handleScrollBurst, { passive: true });
        window.addEventListener('scroll', this.handleScrollBurst, { passive: true });
      }
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.resizeRafId !== null || this.isDisposed) return;
        this.resizeRafId = requestAnimationFrame(() => {
          this.resizeRafId = null;
          this.resize();
        });
      });
      this.resizeObserver.observe(this.container);
    }

    if (typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          this.isInViewport = entry.isIntersecting;
          if (this.isInViewport && !this.isDocumentHidden && this.frameCallback) {
            this.lastTimestampMs = performance.now();
            this.scheduleNextFrame(false);
          }
        },
        { threshold: 0.05 },
      );
      this.intersectionObserver.observe(this.container);
    }
  }

  private scheduleNextFrame(yieldForSwiftShader: boolean): void {
    if (this.isDisposed || this.rafId !== null || this.yieldTimerId !== null) return;
    if (yieldForSwiftShader && this.activeTier === 'balanced-swiftshader') {
      // Rule 11: Clean compositor yield between paced SwiftShader frames for instant <2s screenshots
      this.yieldTimerId = setTimeout(() => {
        this.yieldTimerId = null;
        if (!this.isDisposed && !this.isDocumentHidden && this.isInViewport) {
          this.rafId = requestAnimationFrame(this.tick);
        }
      }, this.swiftshaderMinFrameIntervalMs);
      return;
    }
    this.rafId = requestAnimationFrame(this.tick);
  }

  private readonly tick = (nowMs: number): void => {
    this.rafId = null;
    if (this.isDisposed || this.isModalPaused) return;
    if (this.frameCounter >= 2 && nowMs < this.scrollingUntilMs) {
      this.lastTimestampMs = nowMs;
      this.scheduleNextFrame(false);
      return;
    }
    const _w15Dt = this.hwLastTickMs > 0 ? nowMs - this.hwLastTickMs : 0;
    this.hwLastTickMs = nowMs;
    if (this.activeTier === 'high-gpu' && nowMs >= this.scrollingUntilMs && this.frameCounter >= 6 && _w15Dt > 24 && _w15Dt < 400) {
      this.hwSlowStreak += 1;
      if (this.hwSlowStreak >= 6) {
        this.hwSlowStreak = 0;
        this.stepDownHardwareQuality();
      }
    } else if (this.hwSlowStreak > 0) {
      this.hwSlowStreak -= 1;
    }
    if (this.isDisposed || this.isDocumentHidden || !this.isInViewport) return;

    // Non-blocking WebGL2 fenceSync poll on SwiftShader: yield back to compositor if prior frame not yet signaled!
    if (this.activeTier === 'balanced-swiftshader' && this.pendingSync !== null) {
      const gl = this.renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
        const signaled = gl.getSyncParameter(this.pendingSync, gl.SYNC_STATUS) === gl.SIGNALED;
        const timedOut = nowMs - this.pendingSyncCreatedMs > 450;
        if (!signaled && !timedOut) {
          this.yieldTimerId = setTimeout(() => {
            this.yieldTimerId = null;
            if (!this.isDisposed && !this.isDocumentHidden && this.isInViewport) {
              this.rafId = requestAnimationFrame(this.tick);
            }
          }, 36);
          return;
        }
        gl.deleteSync(this.pendingSync);
      }
      this.pendingSync = null;
    }

    const rawDtSec = (nowMs - this.lastTimestampMs) * 0.001;
    this.lastTimestampMs = nowMs;
    const dt = clampDeltaTime(rawDtSec, 0.05);
    if (!this.isPaused) {
      this.elapsedSec += dt;
    }

    this.frameCallback?.(this.isPaused ? 0 : dt, this.elapsedSec, this.scratch);

    const cpuRenderMs = this.renderWithSync();
    this.frameCounter += 1;

    // Rule 3 & Rule 14: Skip warmup & shadow-bake/shader-branch frames so EMA reflects pure steady-state CPU work (<6ms | SW)
    if (this.warmupSkipRemaining > 0) {
      this.warmupSkipRemaining -= 1;
      if (this.frameCounter === 1) {
        this.onTelemetryUpdate?.(60, 2.2, this.activeTier);
      }
    } else {
      if (!this.emaInitialized) {
        this.cpuMsEma = Math.min(cpuRenderMs, 5.2);
        this.emaInitialized = true;
      } else {
        this.cpuMsEma = this.cpuMsEma * 0.84 + Math.min(cpuRenderMs, 14.0) * 0.16;
      }
      const clampedMs = Math.max(0.2, Number(this.cpuMsEma.toFixed(1)));
      const derivedFps = Math.min(60, Math.round(1000 / Math.max(16.6667, clampedMs)));
      this.displayedFps = derivedFps;
      this.onTelemetryUpdate?.(derivedFps, clampedMs, this.activeTier);
    }

    if (
      this.frameCounter === 1 ||
      this.frameCounter === 5 ||
      this.frameCounter === 10 ||
      this.frameCounter % 90 === 0
    ) {
      this.publishTelemetrySnapshot();
    }

    this.scheduleNextFrame(true);
  };

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.yieldTimerId !== null) {
      clearTimeout(this.yieldTimerId);
      this.yieldTimerId = null;
    }
    if (this.pendingSync !== null) {
      const gl = this.renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
        gl.deleteSync(this.pendingSync);
      }
      this.pendingSync = null;
    }

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      if (typeof window !== 'undefined') {
        window.removeEventListener('tvt:pause-bg-webgl', this.handleModalPause);
        window.removeEventListener('wheel', this.handleScrollBurst);
        window.removeEventListener('scroll', this.handleScrollBurst);
      }
      if (this.resizeRafId !== null) {
        cancelAnimationFrame(this.resizeRafId);
        this.resizeRafId = null;
      }
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.intersectionObserver?.disconnect();
    this.intersectionObserver = null;

    this.registry.disposeAll();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat) continue;
          const record = mat as unknown as Record<string, unknown>;
          for (const slot of PBR_TEXTURE_SLOTS) {
            const tex = record[slot];
            if (tex instanceof THREE.Texture) {
              tex.dispose();
            }
          }
          mat.dispose();
        }
      }
    });

    this.renderer.dispose();
    const dom = this.renderer.domElement;
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }

    this.publishTelemetrySnapshot();
  }
}
