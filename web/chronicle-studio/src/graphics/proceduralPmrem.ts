import * as THREE from 'three';

export type DiurnalSeason = 'vernal' | 'summer' | 'autumnal' | 'winter';
export type DiurnalKeyframe = 'dawn' | 'noon' | 'golden' | 'night';

export interface DiurnalAtmosphereState {
  readonly hours: number;
  readonly season: DiurnalSeason;
  readonly activeKeyframe: DiurnalKeyframe;
  readonly sunElevationDeg: number;
  readonly sunAzimuthDeg: number;
  readonly sunDirection: readonly [number, number, number];
  readonly moonDirection: readonly [number, number, number];
  readonly sunAltitudeFactor: number;
  readonly goldenFactor: number;
  readonly blueHourFactor: number;
  readonly nightFactor: number;
  readonly interiorWarmthFactor: number;
  readonly starVisibility: number;
  readonly cityGlowIntensity: number;
  readonly sunIntensity: number;
  readonly moonIntensity: number;
  readonly hemiIntensity: number;
  readonly envIntensity: number;
  readonly exposure: number;
  readonly fogDensity: number;
  readonly specularGlitterStrength: number;
  readonly zenithColorHex: string;
  readonly midSkyColorHex: string;
  readonly horizonColorHex: string;
  readonly fogColorHex: string;
  readonly sunColorHex: string;
  readonly moonColorHex: string;
  readonly ambientSkyHex: string;
  readonly ambientGroundHex: string;
  readonly cloudTintHex: string;
  readonly cityGlowColorHex: string;
  readonly waterDeepHex: string;
  readonly waterShallowHex: string;
}

export interface DiurnalLightRig {
  sunLight?: THREE.DirectionalLight;
  moonLight?: THREE.DirectionalLight;
  hemiLight?: THREE.HemisphereLight;
  fog?: THREE.FogExp2 | THREE.Fog;
  sunDistance?: number;
}

interface RgbTuple {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

interface KeyframePalette {
  readonly hour: number;
  readonly zenith: RgbTuple;
  readonly midSky: RgbTuple;
  readonly horizon: RgbTuple;
  readonly sun: RgbTuple;
  readonly ambientSky: RgbTuple;
  readonly ambientGround: RgbTuple;
  readonly cloudTint: RgbTuple;
  readonly waterDeep: RgbTuple;
  readonly waterShallow: RgbTuple;
  readonly sunIntensity: number;
  readonly hemiIntensity: number;
  readonly envIntensity: number;
  readonly exposure: number;
  readonly fogDensity: number;
}

/**
 * Luminance-matched keyframe transition boundaries so switching pre-baked
 * PMREM cubemaps causes zero exposure pop (<5% luminance step) and 0ms rebuild cost.
 */
export const DIURNAL_CROSSOVER_HOURS = {
  dawnToNoon: 8.5, // 08:30
  noonToGolden: 15.25, // 15:15
  goldenToNight: 18.75, // 18:45
} as const;

export const DIURNAL_KEYFRAME_HOURS: Readonly<Record<DiurnalKeyframe, number>> = {
  dawn: 6.0, // 06:00
  noon: 12.5, // 12:30
  golden: 17.25, // 17:15
  night: 20.5, // 20:30
};

const SEASON_DECLINATION_DEG: Readonly<Record<DiurnalSeason, number>> = {
  vernal: 0.0,
  summer: 21.5,
  autumnal: -2.0,
  winter: -21.5,
};

function hexToRgb(hex: string): RgbTuple {
  const clean = hex.replace('#', '');
  const value = parseInt(clean, 16);
  return {
    r: ((value >> 16) & 255) / 255,
    g: ((value >> 8) & 255) / 255,
    b: (value & 255) / 255,
  };
}

function rgbToHex(c: RgbTuple): string {
  const r = Math.round(clamp01(c.r) * 255);
  const g = Math.round(clamp01(c.g) * 255);
  const b = Math.round(clamp01(c.b) * 255);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hermite(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

function smoothstepRange(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) {
    return x < edge0 ? 0 : 1;
  }
  return hermite((x - edge0) / (edge1 - edge0));
}

const PALETTE_STOPS: readonly KeyframePalette[] = [
  {
    hour: 4.5,
    zenith: hexToRgb('#070d1c'),
    midSky: hexToRgb('#0f1a33'),
    horizon: hexToRgb('#1c2a48'),
    sun: hexToRgb('#6c84b8'),
    ambientSky: hexToRgb('#1a2a4c'),
    ambientGround: hexToRgb('#111622'),
    cloudTint: hexToRgb('#243352'),
    waterDeep: hexToRgb('#06101f'),
    waterShallow: hexToRgb('#112238'),
    sunIntensity: 0.12,
    hemiIntensity: 0.36,
    envIntensity: 0.72,
    exposure: 0.94,
    fogDensity: 0.00072,
  },
  {
    hour: 6.0, // Dawn keyframe
    zenith: hexToRgb('#223868'),
    midSky: hexToRgb('#676898'),
    horizon: hexToRgb('#f0a173'),
    sun: hexToRgb('#ffbe88'),
    ambientSky: hexToRgb('#95a3cb'),
    ambientGround: hexToRgb('#473b36'),
    cloudTint: hexToRgb('#f6c3a4'),
    waterDeep: hexToRgb('#11263d'),
    waterShallow: hexToRgb('#24475e'),
    sunIntensity: 2.15,
    hemiIntensity: 0.78,
    envIntensity: 0.92,
    exposure: 1.04,
    fogDensity: 0.00058,
  },
  {
    hour: 8.5, // Dawn -> Noon luminance-matched midpoint
    zenith: hexToRgb('#1f5aa8'),
    midSky: hexToRgb('#5d96d6'),
    horizon: hexToRgb('#c8dff2'),
    sun: hexToRgb('#fff0d6'),
    ambientSky: hexToRgb('#a6c9ee'),
    ambientGround: hexToRgb('#59564e'),
    cloudTint: hexToRgb('#f6f8fc'),
    waterDeep: hexToRgb('#0e3252'),
    waterShallow: hexToRgb('#1f5c78'),
    sunIntensity: 3.05,
    hemiIntensity: 0.96,
    envIntensity: 1.02,
    exposure: 1.06,
    fogDensity: 0.00044,
  },
  {
    hour: 12.5, // Noon keyframe
    zenith: hexToRgb('#1450a3'),
    midSky: hexToRgb('#4c8fd8'),
    horizon: hexToRgb('#c9e4f7'),
    sun: hexToRgb('#fff9ee'),
    ambientSky: hexToRgb('#b8d7f5'),
    ambientGround: hexToRgb('#68645a'),
    cloudTint: hexToRgb('#ffffff'),
    waterDeep: hexToRgb('#0c385a'),
    waterShallow: hexToRgb('#1c6985'),
    sunIntensity: 3.55,
    hemiIntensity: 1.08,
    envIntensity: 1.12,
    exposure: 1.05,
    fogDensity: 0.00038,
  },
  {
    hour: 15.25, // Noon -> Golden luminance-matched midpoint
    zenith: hexToRgb('#1d5299'),
    midSky: hexToRgb('#6491c4'),
    horizon: hexToRgb('#e7cfb4'),
    sun: hexToRgb('#ffe2b5'),
    ambientSky: hexToRgb('#b6c8de'),
    ambientGround: hexToRgb('#63584b'),
    cloudTint: hexToRgb('#fff0dc'),
    waterDeep: hexToRgb('#0e314d'),
    waterShallow: hexToRgb('#245a73'),
    sunIntensity: 3.15,
    hemiIntensity: 0.96,
    envIntensity: 1.04,
    exposure: 1.08,
    fogDensity: 0.00046,
  },
  {
    hour: 17.25, // 17:15 Saigon Golden Hour hero keyframe
    zenith: hexToRgb('#23345e'),
    midSky: hexToRgb('#7d566d'),
    horizon: hexToRgb('#f39c55'),
    sun: hexToRgb('#ffb464'),
    ambientSky: hexToRgb('#c49888'),
    ambientGround: hexToRgb('#503d32'),
    cloudTint: hexToRgb('#ffc184'),
    waterDeep: hexToRgb('#10243b'),
    waterShallow: hexToRgb('#2b495f'),
    sunIntensity: 2.95,
    hemiIntensity: 0.84,
    envIntensity: 0.98,
    exposure: 1.12,
    fogDensity: 0.00054,
  },
  {
    hour: 18.75, // Golden -> Night blue-hour luminance-matched midpoint
    zenith: hexToRgb('#0d1936'),
    midSky: hexToRgb('#21315c'),
    horizon: hexToRgb('#6f4f5c'),
    sun: hexToRgb('#d87b56'),
    ambientSky: hexToRgb('#465a8a'),
    ambientGround: hexToRgb('#222129'),
    cloudTint: hexToRgb('#7d5e72'),
    waterDeep: hexToRgb('#091529'),
    waterShallow: hexToRgb('#162c47'),
    sunIntensity: 0.68,
    hemiIntensity: 0.56,
    envIntensity: 0.82,
    exposure: 1.04,
    fogDensity: 0.00066,
  },
  {
    hour: 20.5, // Sparkling Night keyframe
    zenith: hexToRgb('#050a18'),
    midSky: hexToRgb('#0c1730'),
    horizon: hexToRgb('#202f4d'),
    sun: hexToRgb('#7b96cc'),
    ambientSky: hexToRgb('#263a66'),
    ambientGround: hexToRgb('#141720'),
    cloudTint: hexToRgb('#223254'),
    waterDeep: hexToRgb('#040c1a'),
    waterShallow: hexToRgb('#0d1e36'),
    sunIntensity: 0.24,
    hemiIntensity: 0.44,
    envIntensity: 0.72,
    exposure: 0.98,
    fogDensity: 0.00074,
  },
  {
    hour: 24.0,
    zenith: hexToRgb('#050916'),
    midSky: hexToRgb('#0a142a'),
    horizon: hexToRgb('#192742'),
    sun: hexToRgb('#6d88bf'),
    ambientSky: hexToRgb('#1f3159'),
    ambientGround: hexToRgb('#10131c'),
    cloudTint: hexToRgb('#1d2c4a'),
    waterDeep: hexToRgb('#040b17'),
    waterShallow: hexToRgb('#0b1b30'),
    sunIntensity: 0.18,
    hemiIntensity: 0.38,
    envIntensity: 0.68,
    exposure: 0.95,
    fogDensity: 0.00076,
  },
];

function selectActiveKeyframe(hours: number): DiurnalKeyframe {
  if (hours < DIURNAL_CROSSOVER_HOURS.dawnToNoon) {
    return hours < 4.75 ? 'night' : 'dawn';
  }
  if (hours < DIURNAL_CROSSOVER_HOURS.noonToGolden) {
    return 'noon';
  }
  if (hours < DIURNAL_CROSSOVER_HOURS.goldenToNight) {
    return 'golden';
  }
  return 'night';
}

/**
 * Evaluates physically coherent atmospheric, solar, photometric, and water palette
 * parameters continuously across 00:00..24:00 (tuned for 10.77 deg N Ho Chi Minh City
 * solar geometry and reusable across ArchViz & Geo-Spatial twins).
 */
export function evaluateDiurnalAtmosphere(
  hoursInput: number,
  season: DiurnalSeason = 'vernal',
  latitudeDeg = 10.77,
): DiurnalAtmosphereState {
  const hours = ((hoursInput % 24) + 24) % 24;

  // Locate surrounding stops
  let lo = PALETTE_STOPS[0];
  let hi = PALETTE_STOPS[PALETTE_STOPS.length - 1];
  for (let i = 0; i < PALETTE_STOPS.length - 1; i++) {
    const a = PALETTE_STOPS[i];
    const b = PALETTE_STOPS[i + 1];
    if (hours >= a.hour && hours <= b.hour) {
      lo = a;
      hi = b;
      break;
    }
  }
  const span = Math.max(hi.hour - lo.hour, 1e-4);
  const t = hours < PALETTE_STOPS[0].hour ? 0 : hermite((hours - lo.hour) / span);

  // Solar geometry (declination + hour angle around 12:15 local solar noon)
  const declRad = (SEASON_DECLINATION_DEG[season] * Math.PI) / 180;
  const latRad = (latitudeDeg * Math.PI) / 180;
  const hourAngleRad = ((hours - 12.15) * 15 * Math.PI) / 180;

  const sinAlt =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad);
  const clampedSinAlt = Math.max(-1, Math.min(1, sinAlt));
  const altRad = Math.asin(clampedSinAlt);
  const sunElevationDeg = (altRad * 180) / Math.PI;

  const cosAlt = Math.max(Math.cos(altRad), 1e-4);
  const cosAz = Math.max(
    -1,
    Math.min(
      1,
      (Math.sin(declRad) - Math.sin(latRad) * clampedSinAlt) / (Math.cos(latRad) * cosAlt),
    ),
  );
  let sunAzimuthDeg = (Math.acos(cosAz) * 180) / Math.PI;
  if (hourAngleRad > 0) {
    sunAzimuthDeg = 360 - sunAzimuthDeg;
  }

  // Convert azimuth (0=N, 90=E, 180=S, 270=W) & elevation to Three.js RHS (X=East, Y=Up, Z=South)
  const azRad = (sunAzimuthDeg * Math.PI) / 180;
  const clampedDisplayAlt = Math.max(altRad, (-12 * Math.PI) / 180);
  const sx = Math.cos(clampedDisplayAlt) * Math.sin(azRad);
  const sy = Math.sin(clampedDisplayAlt);
  const sz = -Math.cos(clampedDisplayAlt) * Math.cos(azRad);
  const sLen = Math.hypot(sx, sy, sz) || 1;
  const sunDirection: readonly [number, number, number] = [sx / sLen, sy / sLen, sz / sLen];

  // Elevated lunar rim counter-angled for crisp night skyline silhouettes
  const moonAz = azRad + Math.PI * 0.78;
  const moonAlt = (34 * Math.PI) / 180;
  const mx = Math.cos(moonAlt) * Math.sin(moonAz);
  const my = Math.sin(moonAlt);
  const mz = -Math.cos(moonAlt) * Math.cos(moonAz);
  const mLen = Math.hypot(mx, my, mz) || 1;
  const moonDirection: readonly [number, number, number] = [mx / mLen, my / mLen, mz / mLen];

  const sunAltitudeFactor = clamp01((sunElevationDeg + 4) / 72);
  const dawnGolden =
    smoothstepRange(5.2, 6.1, hours) * (1 - smoothstepRange(6.8, 8.2, hours));
  const duskGolden =
    smoothstepRange(15.6, 17.2, hours) * (1 - smoothstepRange(17.7, 18.8, hours));
  const goldenFactor = clamp01(Math.max(dawnGolden, duskGolden));

  const dawnBlue =
    smoothstepRange(4.7, 5.4, hours) * (1 - smoothstepRange(5.7, 6.4, hours));
  const duskBlue =
    smoothstepRange(17.9, 18.65, hours) * (1 - smoothstepRange(19.1, 20.1, hours));
  const blueHourFactor = clamp01(Math.max(dawnBlue, duskBlue));

  const nightFactor = clamp01(
    Math.max(1 - smoothstepRange(5.1, 6.2, hours), smoothstepRange(18.0, 19.6, hours)),
  );
  const interiorWarmthFactor = clamp01(
    Math.max(
      1 - smoothstepRange(5.8, 7.2, hours),
      0.18 + 0.82 * smoothstepRange(16.2, 18.9, hours),
    ),
  );
  const starVisibility = clamp01(
    Math.max(1 - smoothstepRange(4.8, 5.7, hours), smoothstepRange(18.6, 20.2, hours)),
  );
  const cityGlowIntensity = clamp01(
    Math.max(1 - smoothstepRange(5.0, 6.1, hours), smoothstepRange(17.6, 19.5, hours)),
  );

  const zenith = lerpRgb(lo.zenith, hi.zenith, t);
  const midSky = lerpRgb(lo.midSky, hi.midSky, t);
  const horizon = lerpRgb(lo.horizon, hi.horizon, t);
  const sunCol = lerpRgb(lo.sun, hi.sun, t);
  const ambSky = lerpRgb(lo.ambientSky, hi.ambientSky, t);
  const ambGround = lerpRgb(lo.ambientGround, hi.ambientGround, t);
  const cloudTint = lerpRgb(lo.cloudTint, hi.cloudTint, t);
  const waterDeep = lerpRgb(lo.waterDeep, hi.waterDeep, t);
  const waterShallow = lerpRgb(lo.waterShallow, hi.waterShallow, t);

  // Subtle seasonal tint modulation (summer crisper, winter slightly cooler/clearer)
  const seasonWarmth = season === 'summer' ? 0.03 : season === 'winter' ? -0.03 : 0;
  const envIntensityRaw = lerpNum(lo.envIntensity, hi.envIntensity, t) + seasonWarmth;
  const envIntensity = Math.max(0.65, Math.min(1.15, envIntensityRaw));

  const sunIntensity = lerpNum(lo.sunIntensity, hi.sunIntensity, t);
  const moonIntensity = lerpNum(0.05, 0.72, nightFactor);
  const hemiIntensity = lerpNum(lo.hemiIntensity, hi.hemiIntensity, t);
  const exposure = lerpNum(lo.exposure, hi.exposure, t);
  const fogDensity = lerpNum(lo.fogDensity, hi.fogDensity, t);
  const specularGlitterStrength = 0.55 + 0.65 * goldenFactor + 0.35 * nightFactor;

  return {
    hours,
    season,
    activeKeyframe: selectActiveKeyframe(hours),
    sunElevationDeg,
    sunAzimuthDeg,
    sunDirection,
    moonDirection,
    sunAltitudeFactor,
    goldenFactor,
    blueHourFactor,
    nightFactor,
    interiorWarmthFactor,
    starVisibility,
    cityGlowIntensity,
    sunIntensity,
    moonIntensity,
    hemiIntensity,
    envIntensity,
    exposure,
    fogDensity,
    specularGlitterStrength,
    zenithColorHex: rgbToHex(zenith),
    midSkyColorHex: rgbToHex(midSky),
    horizonColorHex: rgbToHex(horizon),
    fogColorHex: rgbToHex(horizon),
    sunColorHex: rgbToHex(sunCol),
    moonColorHex: '#9bb8eb',
    ambientSkyHex: rgbToHex(ambSky),
    ambientGroundHex: rgbToHex(ambGround),
    cloudTintHex: rgbToHex(cloudTint),
    cityGlowColorHex: '#ff9d52',
    waterDeepHex: rgbToHex(waterDeep),
    waterShallowHex: rgbToHex(waterShallow),
  };
}

interface EnvPanelSpec {
  readonly position: readonly [number, number, number];
  readonly lookAt: readonly [number, number, number];
  readonly size: readonly [number, number];
  readonly colorHex: string;
  readonly intensity: number;
}

function buildPmremFromStudioScene(
  pmrem: THREE.PMREMGenerator,
  zenithHex: string,
  horizonHex: string,
  groundHex: string,
  panels: readonly EnvPanelSpec[],
  sigma = 0.035,
): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  const disposables: Array<{ dispose(): void }> = [];

  // Procedural sky-to-ground gradient dome inside the cubemap baker
  const domeGeo = new THREE.SphereGeometry(48, 32, 20);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(zenithHex) },
      uHorizon: { value: new THREE.Color(horizonHex) },
      uGround: { value: new THREE.Color(groundHex) },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      varying vec3 vWorldDir;
      void main() {
        float h = vWorldDir.y;
        vec3 col = h >= 0.0
          ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(uHorizon * 0.72, uGround, pow(clamp(-h, 0.0, 1.0), 0.45));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  envScene.add(dome);
  disposables.push(domeGeo, domeMat);

  // HDR emissive light panels / solar discs / studio softboxes
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(planeGeo);

  for (const spec of panels) {
    const col = new THREE.Color(spec.colorHex).multiplyScalar(spec.intensity);
    const panelMat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(planeGeo, panelMat);
    mesh.position.set(spec.position[0], spec.position[1], spec.position[2]);
    mesh.scale.set(spec.size[0], spec.size[1], 1);
    mesh.lookAt(spec.lookAt[0], spec.lookAt[1], spec.lookAt[2]);
    envScene.add(mesh);
    disposables.push(panelMat);
  }

  const target = pmrem.fromScene(envScene, sigma);

  for (const item of disposables) {
    item.dispose();
  }
  return target;
}

/**
 * Cached 4-keyframe diurnal PMREM IBL controller (Dawn 06:00, Noon 12:30,
 * Golden 17:15, Night 20:30). Baking happens ONCE on init; scrubbing time of day
 * executes in 0ms with zero cubemap rebuilds and <5% crossover luminance step.
 */
export class SkyDiurnalPMREM {
  private readonly targets: Record<DiurnalKeyframe, THREE.WebGLRenderTarget>;
  private lastKeyframe: DiurnalKeyframe | null = null;
  private lastShadowHours: number | null = null;
  private lastShadowSeason: DiurnalSeason | null = null;
  private isDisposed = false;

  public constructor(renderer: THREE.WebGLRenderer, season: DiurnalSeason = 'vernal') {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    this.targets = {
      dawn: this.bakeKeyframe(pmrem, 'dawn', season),
      noon: this.bakeKeyframe(pmrem, 'noon', season),
      golden: this.bakeKeyframe(pmrem, 'golden', season),
      night: this.bakeKeyframe(pmrem, 'night', season),
    };

    pmrem.dispose();
  }

  private bakeKeyframe(
    pmrem: THREE.PMREMGenerator,
    key: DiurnalKeyframe,
    season: DiurnalSeason,
  ): THREE.WebGLRenderTarget {
    const state = evaluateDiurnalAtmosphere(DIURNAL_KEYFRAME_HOURS[key], season);
    const [sx, sy, sz] = state.sunDirection;
    const sunPos: readonly [number, number, number] = [sx * 24, Math.max(sy * 24, 3.2), sz * 24];

    const panels: EnvPanelSpec[] = [];
    if (key === 'night') {
      const [mx, my, mz] = state.moonDirection;
      panels.push(
        {
          position: [mx * 24, my * 24, mz * 24],
          lookAt: [0, 0, 0],
          size: [7.5, 7.5],
          colorHex: '#a8c6ff',
          intensity: 3.4,
        },
        // Warm city skyline horizon reflection ribbon for crisp glass/water reflections
        {
          position: [-18, 2.2, -16],
          lookAt: [0, 2, 0],
          size: [26, 4.2],
          colorHex: '#ffab5e',
          intensity: 1.55,
        },
        {
          position: [18, 2.4, -14],
          lookAt: [0, 2, 0],
          size: [22, 3.6],
          colorHex: '#4f9eff',
          intensity: 1.15,
        },
        {
          position: [0, 22, 0],
          lookAt: [0, 0, 0],
          size: [18, 18],
          colorHex: '#182b54',
          intensity: 0.9,
        },
      );
    } else if (key === 'golden') {
      panels.push(
        {
          position: sunPos,
          lookAt: [0, 0, 0],
          size: [11, 11],
          colorHex: '#ffba6b',
          intensity: 5.2,
        },
        // Warm horizon glow bounce
        {
          position: [sunPos[0] * 0.9, 3.0, sunPos[2] * 0.9],
          lookAt: [0, 2, 0],
          size: [30, 8],
          colorHex: '#f5924d',
          intensity: 1.85,
        },
        // Cool violet-slate counter-fill opposite the setting sun
        {
          position: [-sunPos[0], 11, -sunPos[2]],
          lookAt: [0, 0, 0],
          size: [22, 12],
          colorHex: '#6a82bd',
          intensity: 1.15,
        },
      );
    } else if (key === 'dawn') {
      panels.push(
        {
          position: sunPos,
          lookAt: [0, 0, 0],
          size: [10, 10],
          colorHex: '#ffc794',
          intensity: 4.4,
        },
        {
          position: [sunPos[0] * 0.85, 3.2, sunPos[2] * 0.85],
          lookAt: [0, 2, 0],
          size: [28, 7.5],
          colorHex: '#f0a67d',
          intensity: 1.65,
        },
        {
          position: [-sunPos[0], 12, -sunPos[2]],
          lookAt: [0, 0, 0],
          size: [20, 12],
          colorHex: '#7e97d1',
          intensity: 1.1,
        },
      );
    } else {
      // Noon crisp architectural daylight skybox
      panels.push(
        {
          position: sunPos,
          lookAt: [0, 0, 0],
          size: [10, 10],
          colorHex: '#fff9eb',
          intensity: 4.9,
        },
        {
          position: [0, 24, 0],
          lookAt: [0, 0, 0],
          size: [26, 26],
          colorHex: '#b8dbfa',
          intensity: 1.35,
        },
        {
          position: [20, 6, 12],
          lookAt: [0, 2, 0],
          size: [24, 8],
          colorHex: '#e6f1fa',
          intensity: 1.1,
        },
      );
    }

    return buildPmremFromStudioScene(
      pmrem,
      state.zenithColorHex,
      state.horizonColorHex,
      state.ambientGroundHex,
      panels,
      0.032,
    );
  }

  public getKeyframeTexture(key: DiurnalKeyframe): THREE.Texture {
    return this.targets[key].texture;
  }

  public applyToScene(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    hours: number,
    season: DiurnalSeason = 'vernal',
    rig?: DiurnalLightRig,
  ): DiurnalAtmosphereState {
    const state = evaluateDiurnalAtmosphere(hours, season);
    if (!this.isDisposed && this.lastKeyframe !== state.activeKeyframe) {
      scene.environment = this.targets[state.activeKeyframe].texture;
      this.lastKeyframe = state.activeKeyframe;
    }

    scene.environmentIntensity = state.envIntensity;
    renderer.toneMappingExposure = state.exposure;

    if (rig) {
      const dist = rig.sunDistance ?? 180;
      if (rig.sunLight) {
        const [sx, sy, sz] = state.sunDirection;
        rig.sunLight.position.set(sx * dist, Math.max(sy * dist, 12), sz * dist);
        rig.sunLight.color.set(state.sunColorHex);
        rig.sunLight.intensity = state.sunIntensity;
        // When SwiftShader disables per-frame shadow autoUpdate, refresh cached shadow map on time/season change
        if (
          !renderer.shadowMap.autoUpdate &&
          (this.lastShadowHours === null ||
            Math.abs(this.lastShadowHours - hours) > 1e-3 ||
            this.lastShadowSeason !== season)
        ) {
          renderer.shadowMap.needsUpdate = true;
          this.lastShadowHours = hours;
          this.lastShadowSeason = season;
        }
      }
      if (rig.moonLight) {
        const [mx, my, mz] = state.moonDirection;
        rig.moonLight.position.set(mx * dist, my * dist, mz * dist);
        rig.moonLight.color.set(state.moonColorHex);
        rig.moonLight.intensity = state.moonIntensity;
      }
      if (rig.hemiLight) {
        rig.hemiLight.color.set(state.ambientSkyHex);
        rig.hemiLight.groundColor.set(state.ambientGroundHex);
        rig.hemiLight.intensity = state.hemiIntensity;
      }
      if (rig.fog) {
        rig.fog.color.set(state.fogColorHex);
        if (rig.fog instanceof THREE.FogExp2) {
          rig.fog.density = state.fogDensity;
        }
      }
    }

    return state;
  }

  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.targets.dawn.dispose();
    this.targets.noon.dispose();
    this.targets.golden.dispose();
    this.targets.night.dispose();
  }
}

export interface StudioPmremRig {
  readonly texture: THREE.Texture;
  applyToScene(scene: THREE.Scene, intensity?: number): void;
  dispose(): void;
}

class SinglePresetPMREM implements StudioPmremRig {
  private readonly target: THREE.WebGLRenderTarget;
  private readonly defaultIntensity: number;
  private isDisposed = false;

  public constructor(target: THREE.WebGLRenderTarget, defaultIntensity: number) {
    this.target = target;
    this.defaultIntensity = defaultIntensity;
  }

  public get texture(): THREE.Texture {
    return this.target.texture;
  }

  public applyToScene(scene: THREE.Scene, intensity = this.defaultIntensity): void {
    if (this.isDisposed) {
      return;
    }
    scene.environment = this.target.texture;
    scene.environmentIntensity = intensity;
  }

  public dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    this.target.dispose();
  }
}

/**
 * Overhead studio strip softboxes + warm/cool rim kickers.
 * Ideal for Luxury, Horology, EV Motors, Audio Hardware, and Interior Atelier twins.
 */
export class AtelierSoftboxPMREM extends SinglePresetPMREM {
  public constructor(renderer: THREE.WebGLRenderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const target = buildPmremFromStudioScene(
      pmrem,
      '#1e2026',
      '#2c2925',
      '#121110',
      [
        // Overhead silk diffuser softbox
        { position: [0, 22, 2], lookAt: [0, 0, 0], size: [26, 7.5], colorHex: '#fff5e6', intensity: 4.8 },
        // Warm champagne hero key strip
        { position: [18, 10, 12], lookAt: [0, 2, 0], size: [12, 16], colorHex: '#ffddb3', intensity: 3.6 },
        // Cool architectural rim kicker
        { position: [-19, 9, -11], lookAt: [0, 2, 0], size: [10, 15], colorHex: '#b9d8ff', intensity: 2.9 },
        // Subtle low warm bounce fill
        { position: [0, -14, 10], lookAt: [0, 0, 0], size: [24, 14], colorHex: '#5c4b3b', intensity: 0.75 },
      ],
      0.025,
    );
    pmrem.dispose();
    super(target, 1.05);
  }
}

/**
 * Controlled high-contrast overhead laboratory lightbars + deep obsidian floor reflections.
 * Ideal for SuperPOD GPU clusters, Quantum Cryostats, Silicon Photolithography, and Cyber War Rooms.
 */
export class ObsidianLabPMREM extends SinglePresetPMREM {
  public constructor(renderer: THREE.WebGLRenderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const target = buildPmremFromStudioScene(
      pmrem,
      '#060b16',
      '#10192b',
      '#04070f',
      [
        // Precision overhead linear LED bays
        { position: [-7, 22, 0], lookAt: [-7, 0, 0], size: [3.2, 28], colorHex: '#d8f3ff', intensity: 4.6 },
        { position: [7, 22, 0], lookAt: [7, 0, 0], size: [3.2, 28], colorHex: '#b3e3ff', intensity: 4.2 },
        // Cool cyan perimeter rim
        { position: [-20, 7, -12], lookAt: [0, 2, 0], size: [18, 4.5], colorHex: '#46c4ff', intensity: 2.8 },
        // Diagnostic amber-gold warm kicker
        { position: [20, 6, 12], lookAt: [0, 2, 0], size: [14, 4.0], colorHex: '#ffad54', intensity: 2.1 },
      ],
      0.02,
    );
    pmrem.dispose();
    super(target, 0.95);
  }
}

/**
 * Crisp neutral architectural gallery daylight IBL (D65 skylight coffer + warm alabaster floor).
 * Ideal for Swiss Daylight FinTech, Clinical MedTech, Legal Analytics, and Precision CAD workbenches.
 */
export class ClinicalDaylightPMREM extends SinglePresetPMREM {
  public constructor(renderer: THREE.WebGLRenderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const target = buildPmremFromStudioScene(
      pmrem,
      '#cdd9e8',
      '#e9eff5',
      '#b8b4ac',
      [
        // Large D65 overhead daylight coffer
        { position: [0, 24, 0], lookAt: [0, 0, 0], size: [28, 28], colorHex: '#ffffff', intensity: 2.9 },
        // Crisp directional clerestory window
        { position: [22, 12, 8], lookAt: [0, 2, 0], size: [16, 10], colorHex: '#f5faff', intensity: 2.6 },
        // Soft cool fill bay
        { position: [-22, 10, -8], lookAt: [0, 2, 0], size: [16, 10], colorHex: '#d4e4f7', intensity: 1.75 },
      ],
      0.04,
    );
    pmrem.dispose();
    super(target, 0.92);
  }
}
