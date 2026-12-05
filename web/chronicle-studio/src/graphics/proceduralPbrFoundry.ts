import * as THREE from 'three';

export interface DisposableResource {
  dispose(): void;
}

/**
 * Centralized lifecycle tracker for procedural textures, geometries, materials,
 * and render targets so stage teardown guarantees zero GPU memory leaks.
 */
export class DisposableRegistry {
  private readonly resources = new Set<DisposableResource>();
  private trackedTextures = 0;

  public track<T extends DisposableResource>(resource: T): T {
    if (!this.resources.has(resource)) {
      this.resources.add(resource);
      if (resource instanceof THREE.Texture) {
        this.trackedTextures += 1;
      }
    }
    return resource;
  }

  public trackMany(items: readonly DisposableResource[]): void {
    for (const item of items) {
      this.track(item);
    }
  }

  public get count(): number {
    return this.resources.size;
  }

  public get textureCount(): number {
    return this.trackedTextures;
  }

  public disposeAll(): void {
    for (const res of this.resources) {
      res.dispose();
    }
    this.resources.clear();
    this.trackedTextures = 0;
  }
}

export interface PbrTextureStack {
  readonly id: string;
  readonly size: number;
  readonly map: THREE.DataTexture;
  readonly normalMap: THREE.DataTexture;
  readonly roughnessMap: THREE.DataTexture;
  readonly metalnessMap?: THREE.DataTexture;
  readonly emissiveMap?: THREE.DataTexture;
  readonly heightData?: Float32Array;
  setRepeat(rx: number, ry: number): PbrTextureStack;
  dispose(): void;
}

export interface PbrGeneratorOptions {
  readonly size?: 256 | 512 | 1024;
  readonly seed?: number;
  readonly repeatX?: number;
  readonly repeatY?: number;
  readonly normalStrength?: number;
  readonly registry?: DisposableRegistry;
}

export type BrushedMetalPreset =
  | 'fluted-bronze'
  | 'champagne-gold'
  | 'brushed-titanium'
  | 'anodized-obsidian';

export type ArchitecturalWoodPreset = 'smoked-oak' | 'hinoki-cypress' | 'walnut-slat';

// ---------------------------------------------------------------------------
// Deterministic Seeded Periodic Noise Kernels (Tileable fBM, Worley, Sobel)
// ---------------------------------------------------------------------------

function hash2DPeriodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function valueNoisePeriodic(u: number, v: number, freq: number, seed: number): number {
  const period = Math.max(1, Math.round(freq));
  const fx = u * period;
  const fy = v * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fade(fx - x0);
  const ty = fade(fy - y0);

  const v00 = hash2DPeriodic(x0, y0, period, seed);
  const v10 = hash2DPeriodic(x0 + 1, y0, period, seed);
  const v01 = hash2DPeriodic(x0, y0 + 1, period, seed);
  const v11 = hash2DPeriodic(x0 + 1, y0 + 1, period, seed);

  const nx0 = v00 + (v10 - v00) * tx;
  const nx1 = v01 + (v11 - v01) * tx;
  return nx0 + (nx1 - nx0) * ty;
}

function fbmPeriodic(
  u: number,
  v: number,
  baseFreq: number,
  octaves: number,
  seed: number,
  gain = 0.5,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoisePeriodic(u, v, freq, seed + i * 97);
    norm += amp;
    freq *= 2;
    amp *= gain;
  }
  return norm > 0 ? sum / norm : 0;
}

interface WorleySample {
  readonly f1: number;
  readonly f2MinusF1: number;
  readonly cellId: number;
}

function worleyPeriodic(u: number, v: number, cells: number, seed: number): WorleySample {
  const period = Math.max(1, Math.round(cells));
  const fx = u * period;
  const fy = v * period;
  const cx = Math.floor(fx);
  const cy = Math.floor(fy);

  let d1 = 9.0;
  let d2 = 9.0;
  let bestId = 0;

  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const gx = cx + ox;
      const gy = cy + oy;
      const jx = hash2DPeriodic(gx, gy, period, seed + 17);
      const jy = hash2DPeriodic(gx, gy, period, seed + 53);
      const dx = gx + jx - fx;
      const dy = gy + jy - fy;
      const dist = Math.hypot(dx, dy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestId = hash2DPeriodic(gx, gy, period, seed + 131);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return { f1: Math.min(1, d1), f2MinusF1: Math.min(1, d2 - d1), cellId: bestId };
}

function clampByte(v: number): number {
  const n = Math.round(v * 255);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function createRgbaBuffer(size: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array(new ArrayBuffer(size * size * 4));
}

function buildNormalBufferFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
): Uint8Array<ArrayBuffer> {
  const out = createRgbaBuffer(size);
  const mask = size - 1;
  const isPow2 = (size & mask) === 0;
  const sample = (x: number, y: number): number => {
    const wx = isPow2 ? x & mask : ((x % size) + size) % size;
    const wy = isPow2 ? y & mask : ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // 3x3 Sobel filter for crisp architectural micro-normals
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);

      const idx = (y * size + x) * 4;
      out[idx] = clampByte(nx * invLen * 0.5 + 0.5);
      out[idx + 1] = clampByte(ny * invLen * 0.5 + 0.5);
      out[idx + 2] = clampByte(nz * invLen * 0.5 + 0.5);
      out[idx + 3] = 255;
    }
  }
  return out;
}

function wrapDataTexture(
  data: Uint8Array<ArrayBuffer>,
  size: number,
  colorSpace: THREE.ColorSpace,
  repeatX: number,
  repeatY: number,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function finalizePbrStack(
  id: string,
  size: number,
  albedoRgba: Uint8Array<ArrayBuffer>,
  height: Float32Array,
  roughRgba: Uint8Array<ArrayBuffer>,
  options: PbrGeneratorOptions,
  metalRgba?: Uint8Array<ArrayBuffer>,
  emissiveRgba?: Uint8Array<ArrayBuffer>,
  includeHeightData = false,
): PbrTextureStack {
  const repeatX = options.repeatX ?? 1;
  const repeatY = options.repeatY ?? 1;
  const normalStrength = options.normalStrength ?? 2.4;

  const normalRgba = buildNormalBufferFromHeight(height, size, normalStrength);
  const map = wrapDataTexture(albedoRgba, size, THREE.SRGBColorSpace, repeatX, repeatY);
  const normalMap = wrapDataTexture(normalRgba, size, THREE.NoColorSpace, repeatX, repeatY);
  const roughnessMap = wrapDataTexture(roughRgba, size, THREE.NoColorSpace, repeatX, repeatY);
  const metalnessMap = metalRgba
    ? wrapDataTexture(metalRgba, size, THREE.NoColorSpace, repeatX, repeatY)
    : undefined;
  const emissiveMap = emissiveRgba
    ? wrapDataTexture(emissiveRgba, size, THREE.SRGBColorSpace, repeatX, repeatY)
    : undefined;

  const allTex: THREE.DataTexture[] = [map, normalMap, roughnessMap];
  if (metalnessMap) allTex.push(metalnessMap);
  if (emissiveMap) allTex.push(emissiveMap);

  if (options.registry) {
    options.registry.trackMany(allTex);
  }

  const stack: PbrTextureStack = {
    id,
    size,
    map,
    normalMap,
    roughnessMap,
    metalnessMap,
    emissiveMap,
    heightData: includeHeightData ? height : undefined,
    setRepeat(rx: number, ry: number): PbrTextureStack {
      for (const tex of allTex) {
        tex.repeat.set(rx, ry);
      }
      return stack;
    },
    dispose(): void {
      for (const tex of allTex) {
        tex.dispose();
      }
    },
  };
  return stack;
}

// ---------------------------------------------------------------------------
// 1. Honed Italian Travertine (ArchViz Luxury Facades, Podiums, Interiors)
// ---------------------------------------------------------------------------
export function createItalianTravertinePbr(options: PbrGeneratorOptions = {}): PbrTextureStack {
  const size = options.size ?? 512;
  const seed = options.seed ?? 101;
  const albedo = createRgbaBuffer(size);
  const rough = createRgbaBuffer(size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = fbmPeriodic(u, v, 4, 4, seed, 0.55) * 0.18;
      const strata =
        0.5 +
        0.35 * Math.sin((v * 14 + warp * 10) * Math.PI * 2) +
        0.15 * Math.sin((v * 34 - warp * 16) * Math.PI * 2);
      const grain = fbmPeriodic(u, v, 16, 4, seed + 31, 0.52);
      const pores = worleyPeriodic(u * 2, v * 0.65, 18, seed + 73);
      const pit = pores.f1 < 0.14 ? (0.14 - pores.f1) / 0.14 : 0;

      // Subtle architectural ashlar slab mortar joints (2x4 block layout)
      const slabU = (u * 2) % 1;
      const slabV = (v * 4) % 1;
      const joint = slabU < 0.008 || slabV < 0.01 ? 1.0 : 0.0;

      const veinFactor = clamp01(strata * 0.65 + grain * 0.35);
      const r = lerp(0.76, 0.91, veinFactor) - pit * 0.16 - joint * 0.18;
      const g = lerp(0.71, 0.87, veinFactor) - pit * 0.15 - joint * 0.17;
      const b = lerp(0.62, 0.78, veinFactor) - pit * 0.13 - joint * 0.15;

      const h = clamp01(0.58 + (veinFactor - 0.5) * 0.22 - pit * 0.42 - joint * 0.52);
      const rg = clamp01(0.42 + (1 - veinFactor) * 0.18 + pit * 0.28 + joint * 0.3);

      const idx = (y * size + x) * 4;
      albedo[idx] = clampByte(r);
      albedo[idx + 1] = clampByte(g);
      albedo[idx + 2] = clampByte(b);
      albedo[idx + 3] = 255;

      const rb = clampByte(rg);
      rough[idx] = rb;
      rough[idx + 1] = rb;
      rough[idx + 2] = rb;
      rough[idx + 3] = 255;

      height[y * size + x] = h;
    }
  }

  return finalizePbrStack('italian-travertine', size, albedo, height, rough, {
    normalStrength: 2.2,
    ...options,
  });
}

// ---------------------------------------------------------------------------
// 2. Board-Formed Architectural Concrete (Brutalist/Structural Podiums & Bridges)
// ---------------------------------------------------------------------------
export function createArchitecturalConcretePbr(options: PbrGeneratorOptions = {}): PbrTextureStack {
  const size = options.size ?? 512;
  const seed = options.seed ?? 202;
  const albedo = createRgbaBuffer(size);
  const rough = createRgbaBuffer(size);
  const height = new Float32Array(size * size);

  const planks = 8;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const plankId = Math.floor(v * planks);
    const plankLocalV = (v * planks) % 1;
    const plankShift = hash2DPeriodic(plankId, 3, 64, seed) * 0.08 - 0.04;
    const seam = plankLocalV < 0.025 || plankLocalV > 0.975 ? 1.0 : 0.0;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const aggregate = fbmPeriodic(u, v, 12, 5, seed + 11, 0.55);
      const blotch = fbmPeriodic(u, v, 3, 3, seed + 47, 0.5);
      const woodImprint = fbmPeriodic(u * 0.5, v * 4.0, 8, 3, seed + 89 + plankId * 7, 0.5);

      // Tie-rod form cones at periodic grid stations
      const tieU = ((u * 2 + 0.25) % 1) - 0.5;
      const tieV = ((v * 4 + 0.5) % 1) - 0.5;
      const tieDist = Math.hypot(tieU, tieV * 0.5);
      const tieHole = tieDist < 0.032 ? 1 - tieDist / 0.032 : 0;

      const base = 0.52 + plankShift + (blotch - 0.5) * 0.14 + (aggregate - 0.5) * 0.12;
      const tone = clamp01(base - seam * 0.14 - tieHole * 0.22);

      const h = clamp01(0.55 + (aggregate - 0.5) * 0.24 + (woodImprint - 0.5) * 0.1 - seam * 0.35 - tieHole * 0.55);
      const rg = clamp01(0.68 + (1 - aggregate) * 0.2 + seam * 0.12);

      const idx = (y * size + x) * 4;
      albedo[idx] = clampByte(tone * 0.99);
      albedo[idx + 1] = clampByte(tone * 0.98);
      albedo[idx + 2] = clampByte(tone * 0.95);
      albedo[idx + 3] = 255;

      const rb = clampByte(rg);
      rough[idx] = rb;
      rough[idx + 1] = rb;
      rough[idx + 2] = rb;
      rough[idx + 3] = 255;

      height[y * size + x] = h;
    }
  }

  return finalizePbrStack('architectural-concrete', size, albedo, height, rough, {
    normalStrength: 2.6,
    ...options,
  });
}

// ---------------------------------------------------------------------------
// 3. Brushed Fluted Bronze / Champagne Gold / Titanium / Obsidian Metal
// ---------------------------------------------------------------------------
export interface BrushedMetalOptions extends PbrGeneratorOptions {
  readonly preset?: BrushedMetalPreset;
  readonly flutedRibs?: number;
}

export function createBrushedMetalPbr(options: BrushedMetalOptions = {}): PbrTextureStack {
  const size = options.size ?? 512;
  const seed = options.seed ?? 303;
  const preset = options.preset ?? 'fluted-bronze';
  const flutedRibs = options.flutedRibs ?? (preset === 'fluted-bronze' ? 24 : 0);

  const palettes: Record<
    BrushedMetalPreset,
    { base: readonly [number, number, number]; metal: number; roughBase: number }
  > = {
    'fluted-bronze': { base: [0.62, 0.47, 0.31], metal: 0.92, roughBase: 0.28 },
    'champagne-gold': { base: [0.84, 0.72, 0.52], metal: 0.95, roughBase: 0.22 },
    'brushed-titanium': { base: [0.68, 0.71, 0.74], metal: 0.94, roughBase: 0.24 },
    'anodized-obsidian': { base: [0.16, 0.18, 0.22], metal: 0.86, roughBase: 0.31 },
  };

  const cfg = palettes[preset];
  const albedo = createRgbaBuffer(size);
  const rough = createRgbaBuffer(size);
  const metal = createRgbaBuffer(size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Anisotropic directional micro-brush lines along vertical axis
      const streak = fbmPeriodic(u * 12, v * 0.35, 8, 4, seed, 0.52);
      const fine = valueNoisePeriodic(u * 48, v * 1.5, 4, seed + 41);
      const flute = flutedRibs > 0 ? 0.5 + 0.5 * Math.cos(u * flutedRibs * Math.PI * 2) : 0.5;
      const patina = fbmPeriodic(u, v, 4, 3, seed + 83, 0.5);

      const shade = 0.86 + streak * 0.18 + (flute - 0.5) * 0.14 - (1 - patina) * 0.06;
      const idx = (y * size + x) * 4;
      albedo[idx] = clampByte(cfg.base[0] * shade);
      albedo[idx + 1] = clampByte(cfg.base[1] * shade);
      albedo[idx + 2] = clampByte(cfg.base[2] * shade);
      albedo[idx + 3] = 255;

      const rg = clamp01(cfg.roughBase + (streak - 0.5) * 0.14 + (fine - 0.5) * 0.08 + (1 - flute) * 0.08);
      const rb = clampByte(rg);
      rough[idx] = rb;
      rough[idx + 1] = rb;
      rough[idx + 2] = rb;
      rough[idx + 3] = 255;

      const mb = clampByte(clamp01(cfg.metal - (1 - patina) * 0.08));
      metal[idx] = mb;
      metal[idx + 1] = mb;
      metal[idx + 2] = mb;
      metal[idx + 3] = 255;

      height[y * size + x] = clamp01(0.45 + flute * 0.42 + (streak - 0.5) * 0.14);
    }
  }

  return finalizePbrStack(
    `brushed-metal-${preset}`,
    size,
    albedo,
    height,
    rough,
    { normalStrength: flutedRibs > 0 ? 3.2 : 1.6, ...options },
    metal,
  );
}

// ---------------------------------------------------------------------------
// 4. Curtain-Wall Glass Mullions (Unitized Architectural Glazing Grid)
// ---------------------------------------------------------------------------
export interface CurtainWallOptions extends PbrGeneratorOptions {
  readonly cols?: number;
  readonly rows?: number;
  readonly includeEmissive?: boolean;
}

export function createCurtainWallMullionPbr(options: CurtainWallOptions = {}): PbrTextureStack {
  const size = options.size ?? 512;
  const seed = options.seed ?? 404;
  const cols = options.cols ?? 4;
  const rows = options.rows ?? 4;
  const includeEmissive = options.includeEmissive ?? true;

  const albedo = createRgbaBuffer(size);
  const rough = createRgbaBuffer(size);
  const metal = createRgbaBuffer(size);
  const emissive = includeEmissive ? createRgbaBuffer(size) : undefined;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const cellY = Math.floor(v * rows);
    const lv = (v * rows) % 1;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const cellX = Math.floor(u * cols);
      const lu = (u * cols) % 1;

      const isMullionV = lu < 0.055 || lu > 0.945;
      const isTransomH = lv < 0.045 || lv > 0.955;
      const isSpandrel = lv < 0.2;
      const isFrame = isMullionV || isTransomH;

      const glassRipple = fbmPeriodic(u, v, 6, 3, seed + 19, 0.45);
      const cellSeed = hash2DPeriodic(cellX, cellY, Math.max(cols, rows), seed + 61);
      const lit = cellSeed > 0.36 ? 1 : 0;

      const idx = (y * size + x) * 4;
      if (isFrame) {
        // Dark anodized bronze-charcoal structural mullion
        albedo[idx] = clampByte(0.16);
        albedo[idx + 1] = clampByte(0.14);
        albedo[idx + 2] = clampByte(0.12);
        albedo[idx + 3] = 255;

        const rb = clampByte(0.32);
        rough[idx] = rb;
        rough[idx + 1] = rb;
        rough[idx + 2] = rb;
        rough[idx + 3] = 255;

        const mb = clampByte(0.88);
        metal[idx] = mb;
        metal[idx + 1] = mb;
        metal[idx + 2] = mb;
        metal[idx + 3] = 255;

        height[y * size + x] = 0.88;
      } else if (isSpandrel) {
        // Architectural shadow-box slab spandrel panel
        albedo[idx] = clampByte(0.18 + glassRipple * 0.05);
        albedo[idx + 1] = clampByte(0.22 + glassRipple * 0.05);
        albedo[idx + 2] = clampByte(0.26 + glassRipple * 0.05);
        albedo[idx + 3] = 255;

        const rb = clampByte(0.24);
        rough[idx] = rb;
        rough[idx + 1] = rb;
        rough[idx + 2] = rb;
        rough[idx + 3] = 255;

        const mb = clampByte(0.45);
        metal[idx] = mb;
        metal[idx + 1] = mb;
        metal[idx + 2] = mb;
        metal[idx + 3] = 255;

        height[y * size + x] = 0.56;
      } else {
        // Low-E solar-control architectural glazing
        albedo[idx] = clampByte(0.11 + glassRipple * 0.04);
        albedo[idx + 1] = clampByte(0.18 + glassRipple * 0.05);
        albedo[idx + 2] = clampByte(0.24 + glassRipple * 0.06);
        albedo[idx + 3] = 255;

        const rb = clampByte(0.06 + glassRipple * 0.04);
        rough[idx] = rb;
        rough[idx + 1] = rb;
        rough[idx + 2] = rb;
        rough[idx + 3] = 255;

        const mb = clampByte(0.15);
        metal[idx] = mb;
        metal[idx + 1] = mb;
        metal[idx + 2] = mb;
        metal[idx + 3] = 255;

        height[y * size + x] = 0.25 + glassRipple * 0.04;

        if (emissive && lit) {
          const verticalGrad = clamp01(0.4 + 0.6 * ((lv - 0.2) / 0.75));
          const kelvinMix = hash2DPeriodic(cellX + 7, cellY + 3, 32, seed + 97);
          emissive[idx] = clampByte(lerp(0.95, 1.0, kelvinMix) * verticalGrad * 0.85);
          emissive[idx + 1] = clampByte(lerp(0.68, 0.86, kelvinMix) * verticalGrad * 0.85);
          emissive[idx + 2] = clampByte(lerp(0.38, 0.65, kelvinMix) * verticalGrad * 0.85);
          emissive[idx + 3] = 255;
        }
      }

      if (emissive && (isFrame || isSpandrel || !lit)) {
        emissive[idx] = 0;
        emissive[idx + 1] = 0;
        emissive[idx + 2] = 0;
        emissive[idx + 3] = 255;
      }
    }
  }

  return finalizePbrStack(
    'curtain-wall-mullion',
    size,
    albedo,
    height,
    rough,
    { normalStrength: 3.4, ...options },
    metal,
    emissive,
  );
}

// ---------------------------------------------------------------------------
// 5. Forged Carbon Weave / Chopped Composite (EV Motors, Aero, Horology)
// ---------------------------------------------------------------------------
export interface ForgedCarbonOptions extends PbrGeneratorOptions {
  readonly pattern?: 'forged' | 'twill';
}

export function createForgedCarbonPbr(options: ForgedCarbonOptions = {}): PbrTextureStack {
  const size = options.size ?? 512;
  const seed = options.seed ?? 505;
  const pattern = options.pattern ?? 'forged';
  const albedo = createRgbaBuffer(size);
  const rough = createRgbaBuffer(size);
  const metal = createRgbaBuffer(size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let sheen = 0.5;
      let h = 0.5;

      if (pattern === 'twill') {
        const tx = Math.floor(u * 48);
        const ty = Math.floor(v * 48);
        const diag = ((tx + ty) % 4) < 2;
        const fx = (u * 48) % 1;
        const fy = (v * 48) % 1;
        const crown = diag ? Math.sin(fx * Math.PI) : Math.sin(fy * Math.PI);
        sheen = (diag ? 0.35 : 0.72) * (0.65 + 0.35 * crown);
        h = 0.35 + crown * 0.55;
      } else {
        const w1 = worleyPeriodic(u, v, 14, seed);
        const w2 = worleyPeriodic(u + 0.37, v + 0.61, 22, seed + 43);
        const angle = w1.cellId * Math.PI * 2;
        const proj = u * Math.cos(angle) + v * Math.sin(angle);
        const fiber = 0.5 + 0.5 * Math.sin(proj * 120);
        const flakeTone = w1.cellId * 0.55 + w2.cellId * 0.45;
        sheen = clamp01(0.22 + flakeTone * 0.52 + fiber * 0.16);
        h = clamp01(0.4 + w1.f2MinusF1 * 0.35 + fiber * 0.18);
      }

      const idx = (y * size + x) * 4;
      const lum = lerp(0.06, 0.22, sheen);
      albedo[idx] = clampByte(lum);
      albedo[idx + 1] = clampByte(lum * 1.02);
      albedo[idx + 2] = clampByte(lum * 1.08);
      albedo[idx + 3] = 255;

      const rb = clampByte(lerp(0.16, 0.44, 1 - sheen));
      rough[idx] = rb;
      rough[idx + 1] = rb;
      rough[idx + 2] = rb;
      rough[idx + 3] = 255;

      const mb = clampByte(0.25 + sheen * 0.35);
      metal[idx] = mb;
      metal[idx + 1] = mb;
      metal[idx + 2] = mb;
      metal[idx + 3] = 255;

      height[y * size + x] = h;
    }
  }

  return finalizePbrStack(
    `forged-carbon-${pattern}`,
    size,
    albedo,
    height,
    rough,
    { normalStrength: 2.2, ...options },
    metal,
  );
}

// ---------------------------------------------------------------------------
// 6. Smoked Oak / Hinoki Cypress / Walnut Architectural Timber
// ---------------------------------------------------------------------------
export interface ArchitecturalWoodOptions extends PbrGeneratorOptions {
  readonly preset?: ArchitecturalWoodPreset;
  readonly planks?: number;
}

export function createArchitecturalWoodPbr(
  options: ArchitecturalWoodOptions = {},
): PbrTextureStack {
  const size = options.size ?? 512;
  const seed = options.seed ?? 606;
  const preset = options.preset ?? 'smoked-oak';
  const planks = options.planks ?? 6;

  const styles: Record<
    ArchitecturalWoodPreset,
    { light: readonly [number, number, number]; dark: readonly [number, number, number]; rough: number }
  > = {
    'smoked-oak': { light: [0.34, 0.24, 0.17], dark: [0.16, 0.11, 0.08], rough: 0.56 },
    'hinoki-cypress': { light: [0.85, 0.74, 0.58], dark: [0.68, 0.55, 0.39], rough: 0.48 },
    'walnut-slat': { light: [0.43, 0.28, 0.18], dark: [0.21, 0.13, 0.08], rough: 0.44 },
  };
  const style = styles[preset];

  const albedo = createRgbaBuffer(size);
  const rough = createRgbaBuffer(size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const plankIdx = Math.floor(u * planks);
      const localU = (u * planks) % 1;
      const groove = localU < 0.025 || localU > 0.975 ? 1.0 : 0.0;
      const plankOffset = hash2DPeriodic(plankIdx, 5, 32, seed) * 3.7;

      const warp = fbmPeriodic(u * 1.5, v * 0.4, 4, 4, seed + plankIdx * 13, 0.52);
      const ringCoord = (u * planks * 1.3 + warp * 2.4 + plankOffset) * Math.PI * 2;
      const rings = 0.5 + 0.5 * Math.sin(ringCoord);
      const fineFiber = valueNoisePeriodic(u * 40, v * 4, 4, seed + 71);
      const grain = clamp01(Math.pow(rings, 0.75) * 0.78 + fineFiber * 0.22);

      const idx = (y * size + x) * 4;
      albedo[idx] = clampByte(lerp(style.dark[0], style.light[0], grain) * (1 - groove * 0.55));
      albedo[idx + 1] = clampByte(lerp(style.dark[1], style.light[1], grain) * (1 - groove * 0.55));
      albedo[idx + 2] = clampByte(lerp(style.dark[2], style.light[2], grain) * (1 - groove * 0.55));
      albedo[idx + 3] = 255;

      const rb = clampByte(clamp01(style.rough + (1 - grain) * 0.18 + groove * 0.22));
      rough[idx] = rb;
      rough[idx + 1] = rb;
      rough[idx + 2] = rb;
      rough[idx + 3] = 255;

      height[y * size + x] = clamp01(0.55 + (grain - 0.5) * 0.22 - groove * 0.5);
    }
  }

  return finalizePbrStack(`wood-${preset}`, size, albedo, height, rough, {
    normalStrength: 2.3,
    ...options,
  });
}

// ---------------------------------------------------------------------------
// 7. Optical Breadboard (Precision M6 Threaded Lab Table for Robotics/Optics)
// ---------------------------------------------------------------------------
export interface OpticalBreadboardOptions extends PbrGeneratorOptions {
  readonly holesPerTile?: number;
}

export function createOpticalBreadboardPbr(
  options: OpticalBreadboardOptions = {},
): PbrTextureStack {
  const size = options.size ?? 512;
  const seed = options.seed ?? 707;
  const holes = options.holesPerTile ?? 8;

  const albedo = createRgbaBuffer(size);
  const rough = createRgbaBuffer(size);
  const metal = createRgbaBuffer(size);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const lv = ((v * holes) % 1) - 0.5;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const lu = ((u * holes) % 1) - 0.5;
      const dist = Math.hypot(lu, lv);

      const brush = fbmPeriodic(u * 2, v * 16, 6, 3, seed, 0.5);
      const isHole = dist < 0.135;
      const isChamfer = !isHole && dist < 0.19;

      const idx = (y * size + x) * 4;
      if (isHole) {
        albedo[idx] = clampByte(0.03);
        albedo[idx + 1] = clampByte(0.035);
        albedo[idx + 2] = clampByte(0.04);
        albedo[idx + 3] = 255;
        rough[idx] = rough[idx + 1] = rough[idx + 2] = clampByte(0.85);
        rough[idx + 3] = 255;
        metal[idx] = metal[idx + 1] = metal[idx + 2] = clampByte(0.25);
        metal[idx + 3] = 255;
        height[y * size + x] = 0.05;
      } else if (isChamfer) {
        // Machined steel beveled counterbore lip
        albedo[idx] = clampByte(0.56);
        albedo[idx + 1] = clampByte(0.59);
        albedo[idx + 2] = clampByte(0.63);
        albedo[idx + 3] = 255;
        rough[idx] = rough[idx + 1] = rough[idx + 2] = clampByte(0.22);
        rough[idx + 3] = 255;
        metal[idx] = metal[idx + 1] = metal[idx + 2] = clampByte(0.95);
        metal[idx + 3] = 255;
        height[y * size + x] = 0.3 + ((dist - 0.135) / 0.055) * 0.52;
      } else {
        // Matte black anodized steel surface
        const tone = 0.11 + brush * 0.04;
        albedo[idx] = clampByte(tone);
        albedo[idx + 1] = clampByte(tone * 1.04);
        albedo[idx + 2] = clampByte(tone * 1.12);
        albedo[idx + 3] = 255;
        const rb = clampByte(0.34 + brush * 0.12);
        rough[idx] = rough[idx + 1] = rough[idx + 2] = rb;
        rough[idx + 3] = 255;
        const mb = clampByte(0.82);
        metal[idx] = metal[idx + 1] = metal[idx + 2] = mb;
        metal[idx + 3] = 255;
        height[y * size + x] = 0.84 + (brush - 0.5) * 0.04;
      }
    }
  }

  return finalizePbrStack(
    'optical-breadboard',
    size,
    albedo,
    height,
    rough,
    { normalStrength: 3.6, ...options },
    metal,
  );
}

// ---------------------------------------------------------------------------
// 8. Copper PCB Traces & ENIG Pads (Silicon, AI SuperPOD, Robotics Hardware)
// ---------------------------------------------------------------------------
export interface CopperPcbOptions extends PbrGeneratorOptions {
  readonly solderMask?: 'obsidian' | 'emerald';
}

export function createCopperPcbPbr(options: CopperPcbOptions = {}): PbrTextureStack {
  const size = options.size ?? 512;
  const seed = options.seed ?? 808;
  const maskTone = options.solderMask ?? 'obsidian';
  const maskRgb: readonly [number, number, number] =
    maskTone === 'emerald' ? [0.05, 0.22, 0.14] : [0.06, 0.09, 0.14];

  const albedo = createRgbaBuffer(size);
  const rough = createRgbaBuffer(size);
  const metal = createRgbaBuffer(size);
  const emissive = createRgbaBuffer(size);
  const height = new Float32Array(size * size);

  const grid = 16;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const gy = Math.floor(v * grid);
    const lv = (v * grid) % 1;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const gx = Math.floor(u * grid);
      const lu = (u * grid) % 1;

      const cellRand = hash2DPeriodic(gx, gy, grid, seed);
      const traceH = cellRand > 0.35 && Math.abs(lv - 0.5) < 0.09;
      const traceV = cellRand < 0.62 && Math.abs(lu - 0.5) < 0.09;
      const diagTrace = cellRand > 0.72 && Math.abs(lu - lv) < 0.08;
      const viaDist = Math.hypot(lu - 0.5, lv - 0.5);
      const isViaPad = cellRand > 0.58 && viaDist < 0.24 && viaDist > 0.09;
      const isViaDrill = cellRand > 0.58 && viaDist <= 0.09;
      const isTrace = !isViaDrill && (traceH || traceV || diagTrace);
      const isActiveBus = cellRand > 0.84 && isTrace;

      const idx = (y * size + x) * 4;
      if (isViaDrill) {
        albedo[idx] = albedo[idx + 1] = albedo[idx + 2] = clampByte(0.02);
        albedo[idx + 3] = 255;
        rough[idx] = rough[idx + 1] = rough[idx + 2] = clampByte(0.8);
        rough[idx + 3] = 255;
        metal[idx] = metal[idx + 1] = metal[idx + 2] = clampByte(0.1);
        metal[idx + 3] = 255;
        emissive[idx] = emissive[idx + 1] = emissive[idx + 2] = 0;
        emissive[idx + 3] = 255;
        height[y * size + x] = 0.06;
      } else if (isViaPad) {
        // ENIG gold pad
        albedo[idx] = clampByte(0.86);
        albedo[idx + 1] = clampByte(0.68);
        albedo[idx + 2] = clampByte(0.32);
        albedo[idx + 3] = 255;
        rough[idx] = rough[idx + 1] = rough[idx + 2] = clampByte(0.18);
        rough[idx + 3] = 255;
        metal[idx] = metal[idx + 1] = metal[idx + 2] = clampByte(0.96);
        metal[idx + 3] = 255;
        emissive[idx] = emissive[idx + 1] = emissive[idx + 2] = 0;
        emissive[idx + 3] = 255;
        height[y * size + x] = 0.88;
      } else if (isTrace) {
        // Raised copper trace under solder mask
        albedo[idx] = clampByte(maskRgb[0] + 0.14);
        albedo[idx + 1] = clampByte(maskRgb[1] + 0.11);
        albedo[idx + 2] = clampByte(maskRgb[2] + 0.08);
        albedo[idx + 3] = 255;
        rough[idx] = rough[idx + 1] = rough[idx + 2] = clampByte(0.24);
        rough[idx + 3] = 255;
        metal[idx] = metal[idx + 1] = metal[idx + 2] = clampByte(0.68);
        metal[idx + 3] = 255;
        if (isActiveBus) {
          emissive[idx] = clampByte(0.12);
          emissive[idx + 1] = clampByte(0.75);
          emissive[idx + 2] = clampByte(0.98);
        } else {
          emissive[idx] = emissive[idx + 1] = emissive[idx + 2] = 0;
        }
        emissive[idx + 3] = 255;
        height[y * size + x] = 0.74;
      } else {
        const weave = valueNoisePeriodic(u * 32, v * 32, 4, seed + 19) * 0.03;
        albedo[idx] = clampByte(maskRgb[0] + weave);
        albedo[idx + 1] = clampByte(maskRgb[1] + weave);
        albedo[idx + 2] = clampByte(maskRgb[2] + weave);
        albedo[idx + 3] = 255;
        rough[idx] = rough[idx + 1] = rough[idx + 2] = clampByte(0.42);
        rough[idx + 3] = 255;
        metal[idx] = metal[idx + 1] = metal[idx + 2] = clampByte(0.14);
        metal[idx + 3] = 255;
        emissive[idx] = emissive[idx + 1] = emissive[idx + 2] = 0;
        emissive[idx + 3] = 255;
        height[y * size + x] = 0.42 + weave;
      }
    }
  }

  return finalizePbrStack(
    `copper-pcb-${maskTone}`,
    size,
    albedo,
    height,
    rough,
    { normalStrength: 3.0, ...options },
    metal,
    emissive,
  );
}

// ---------------------------------------------------------------------------
// 9. Terrain Height & Slope-Splat PBR Stack (Geo-Spatial, Bridges, Climate, Rail)
// ---------------------------------------------------------------------------
export interface TerrainPbrOptions extends PbrGeneratorOptions {
  readonly biome?: 'alpine-fjord' | 'tropical-estuary' | 'arid-ridge';
}

export function createTerrainHeightSplatPbr(options: TerrainPbrOptions = {}): PbrTextureStack {
  const size = options.size ?? 512;
  const seed = options.seed ?? 909;
  const biome = options.biome ?? 'alpine-fjord';

  const albedo = createRgbaBuffer(size);
  const rough = createRgbaBuffer(size);
  const height = new Float32Array(size * size);

  // Pass 1: Ridged multifractal terrain heightfield
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const base = fbmPeriodic(u, v, 3, 5, seed, 0.52);
      const ridgeRaw = 1 - Math.abs(fbmPeriodic(u, v, 5, 4, seed + 41, 0.5) * 2 - 1);
      const ridge = ridgeRaw * ridgeRaw;
      const detail = fbmPeriodic(u, v, 18, 3, seed + 89, 0.5);
      height[y * size + x] = clamp01(base * 0.56 + ridge * 0.34 + detail * 0.1);
    }
  }

  // Pass 2: Slope & elevation biome splatting
  const mask = size - 1;
  const isPow2 = (size & mask) === 0;
  const sampleH = (x: number, y: number): number => {
    const wx = isPow2 ? x & mask : ((x % size) + size) % size;
    const wy = isPow2 ? y & mask : ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = height[y * size + x];
      const gx = (sampleH(x + 1, y) - sampleH(x - 1, y)) * size * 0.18;
      const gy = (sampleH(x, y + 1) - sampleH(x, y - 1)) * size * 0.18;
      const slope = clamp01(Math.hypot(gx, gy) * 1.4);

      let r = 0.25;
      let g = 0.35;
      let b = 0.22;
      let rg = 0.82;

      if (biome === 'tropical-estuary') {
        // Coastal silt -> lush tropical foliage -> urban/granite ridge
        const lush = clamp01((h - 0.18) / 0.45);
        r = lerp(0.46, 0.17, lush);
        g = lerp(0.42, 0.33, lush);
        b = lerp(0.32, 0.18, lush);
        // Steep bank exposes dark wet basalt
        r = lerp(r, 0.26, slope);
        g = lerp(g, 0.25, slope);
        b = lerp(b, 0.24, slope);
        rg = lerp(0.55, 0.88, clamp01(h * 1.2));
      } else if (biome === 'arid-ridge') {
        const elev = clamp01((h - 0.2) / 0.65);
        r = lerp(0.58, 0.44, elev);
        g = lerp(0.44, 0.34, elev);
        b = lerp(0.31, 0.27, elev);
        r = lerp(r, 0.35, slope);
        g = lerp(g, 0.28, slope);
        b = lerp(b, 0.24, slope);
        rg = 0.88 - slope * 0.14;
      } else {
        // Alpine fjord: shoreline rock -> deep pine/meadow -> granite cliff -> snow ridge
        const meadow = clamp01((h - 0.15) / 0.35);
        const snow = clamp01((h - 0.72) / 0.18) * (1 - slope * 0.75);
        r = lerp(0.32, 0.2, meadow);
        g = lerp(0.31, 0.34, meadow);
        b = lerp(0.28, 0.21, meadow);
        // Exposed granite cliff on steep slopes
        r = lerp(r, 0.37, slope);
        g = lerp(g, 0.38, slope);
        b = lerp(b, 0.4, slope);
        // Snow cap
        r = lerp(r, 0.91, snow);
        g = lerp(g, 0.93, snow);
        b = lerp(b, 0.96, snow);
        rg = lerp(0.86, 0.42, snow);
      }

      const idx = (y * size + x) * 4;
      albedo[idx] = clampByte(r);
      albedo[idx + 1] = clampByte(g);
      albedo[idx + 2] = clampByte(b);
      albedo[idx + 3] = 255;

      const rb = clampByte(rg);
      rough[idx] = rb;
      rough[idx + 1] = rb;
      rough[idx + 2] = rb;
      rough[idx + 3] = 255;
    }
  }

  return finalizePbrStack(
    `terrain-${biome}`,
    size,
    albedo,
    height,
    rough,
    { normalStrength: 4.0, ...options },
    undefined,
    undefined,
    true,
  );
}
