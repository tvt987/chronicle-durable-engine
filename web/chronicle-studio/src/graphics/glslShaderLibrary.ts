import * as THREE from 'three';
import type { DiurnalAtmosphereState } from './proceduralPmrem';

// ---------------------------------------------------------------------------
// 1. WaterFresnelGLSL
// 4-octave Gerstner/FBM wave normals, GGX sun/moon glitter, analytic vertical
// skyline/tower reflection lobes uReflectors[12], shoreline quay foam,
// Kelvin boat wakes uBoatPos[3], horizon-matched grazing Fresnel.
// ---------------------------------------------------------------------------

export const WATER_FRESNEL_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uWaveScale;
  uniform float uWaveSpeed;

  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying float vDistToCam;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    float dist = length(cameraPosition - worldPos.xyz);
    vDistToCam = dist;

    // Gentle distance-damped Gerstner swell so horizon never detaches
    float damp = 1.0 / (1.0 + dist * 0.012);
    float t = uTime * uWaveSpeed;
    float s = uWaveScale;
    float w1 = sin(dot(worldPos.xz * s, vec2(0.82, 0.57)) * 1.15 + t * 1.35) * 0.065;
    float w2 = sin(dot(worldPos.xz * s, vec2(-0.48, 0.88)) * 1.85 - t * 1.65) * 0.04;
    worldPos.y += (w1 + w2) * damp;

    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

export const WATER_FRESNEL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uWaveScale;
  uniform float uWaveSpeed;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uMoonDirection;
  uniform vec3 uMoonColor;
  uniform float uNightFactor;
  uniform vec3 uHorizonColor;
  uniform vec3 uZenithColor;
  uniform vec3 uWaterDeepColor;
  uniform vec3 uWaterShallowColor;
  uniform float uSpecularGlitter;
  uniform float uFogDensity;
  uniform float uShorelineZ;
  uniform float uShorelineWidth;
  uniform int uReflectorCount;
  uniform vec4 uReflectors[12];
  uniform vec3 uReflectorColors[12];
  uniform vec4 uBoatPos[3];

  varying vec3 vWorldPos;
  varying vec2 vUv;
  varying float vDistToCam;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  // 4-octave Gerstner wave height + FBM micro-ripple field
  float evaluateWaveHeight(vec2 xz, float t) {
    vec2 p = xz * uWaveScale;
    float h = 0.0;
    h += sin(dot(p, vec2(0.84, 0.54)) * 1.4 + t * 1.45) * 0.28;
    h += sin(dot(p, vec2(-0.52, 0.85)) * 2.3 - t * 1.85) * 0.19;
    h += sin(dot(p, vec2(0.28, -0.96)) * 4.1 + t * 2.45) * 0.11;
    h += sin(dot(p, vec2(-0.91, -0.41)) * 6.8 - t * 3.10) * 0.06;
    h += (fbm3(p * 2.6 + vec2(t * 0.35, -t * 0.28)) - 0.5) * 0.18;
    return h;
  }

  float ggxSpecular(vec3 N, vec3 V, vec3 L, float rough) {
    vec3 H = normalize(V + L);
    float NdotH = max(dot(N, H), 0.0);
    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.001);
    float a = rough * rough;
    float a2 = a * a;
    float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159265 * denom * denom + 1e-5);
    float k = (rough + 1.0) * (rough + 1.0) * 0.125;
    float G = (NdotV / (NdotV * (1.0 - k) + k)) * (NdotL / (NdotL * (1.0 - k) + k));
    return D * G * 0.25;
  }

  void main() {
    float t = uTime * uWaveSpeed;
    vec3 V = normalize(cameraPosition - vWorldPos);
    float distAtten = 1.0 / (1.0 + vDistToCam * 0.0075);

    // Finite-difference wave normal with distance anti-aliasing
    float eps = 0.18 + vDistToCam * 0.0018;
    float hC = evaluateWaveHeight(vWorldPos.xz, t);
    float hX = evaluateWaveHeight(vWorldPos.xz + vec2(eps, 0.0), t);
    float hZ = evaluateWaveHeight(vWorldPos.xz + vec2(0.0, eps), t);
    vec2 waveGrad = vec2(hX - hC, hZ - hC) / eps;

    // Kelvin V-wakes from up to 3 moving waterbus/yachts
    float wakeFoam = 0.0;
    for (int i = 0; i < 3; i++) {
      vec4 boat = uBoatPos[i];
      if (boat.w > 0.01) {
        vec2 rel = vWorldPos.xz - boat.xy;
        float c = cos(boat.z);
        float s = sin(boat.z);
        // Local coordinates: along > 0 is behind the boat stern
        float along = -(rel.x * c + rel.y * s);
        float across = -rel.x * s + rel.y * c;
        if (along > 0.0 && along < 42.0) {
          float wedgeHalf = 0.85 + along * 0.353; // ~19.47 deg Kelvin half-angle
          float armDist = abs(abs(across) - wedgeHalf);
          float decay = exp(-along * 0.065) * boat.w;
          float crest = exp(-armDist * armDist * 0.95) * decay;
          float ripple = sin(along * 1.45 - armDist * 2.8 - uTime * 4.5);
          waveGrad += vec2(sign(across) * crest * ripple * 0.55, crest * ripple * 0.35);
          float sternTrail = exp(-(across * across) / (0.6 + along * 0.09)) * exp(-along * 0.12) * boat.w;
          wakeFoam = max(wakeFoam, clamp(crest * 0.85 + sternTrail * 0.95, 0.0, 1.0));
        }
      }
    }

    vec3 N = normalize(vec3(-waveGrad.x * 0.34 * distAtten, 1.0, -waveGrad.y * 0.34 * distAtten));
    float NdotV = max(dot(N, V), 0.001);

    // Grazing Schlick Fresnel (F0 = 0.02 for water)
    float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);

    // Sky reflection gradient matched 1:1 with AtmosphericSkyGLSL
    vec3 R = reflect(-V, N);
    float rY = clamp(R.y, 0.0, 1.0);
    vec3 skyRefl = mix(uHorizonColor, uZenithColor, pow(rY, 0.58));

    // Analytic vertical tower/bridge/skyline reflection lobes uReflectors[12]
    vec3 skylineRefl = vec3(0.0);
    vec2 viewDirXZ = normalize(vWorldPos.xz - cameraPosition.xz + vec2(1e-5));
    for (int i = 0; i < 12; i++) {
      if (i >= uReflectorCount) break;
      vec4 ref = uReflectors[i];
      vec2 toRef = ref.xy - vWorldPos.xz;
      float fwd = dot(toRef, viewDirXZ);
      if (fwd > 1.0) {
        float lat = abs(toRef.x * (-viewDirXZ.y) + toRef.y * viewDirXZ.x);
        float wobble = (N.x * 5.2 + N.z * 3.8) * (0.4 + fwd * 0.012);
        float width = max(ref.z, 1.5) * (1.0 + fwd * 0.004);
        float horizLobe = exp(-pow((lat + wobble) / width, 2.0));
        float streakRange = max(ref.w * 28.0, 12.0);
        float vertLobe = exp(-fwd / streakRange) * smoothstep(0.0, 4.0, fwd);
        float shimmer = 0.65 + 0.35 * sin(vWorldPos.z * 0.9 + vWorldPos.x * 0.4 + uTime * 2.2 + float(i));
        skylineRefl += uReflectorColors[i] * horizLobe * vertLobe * shimmer * (0.35 + 0.95 * uNightFactor);
      }
    }

    // Water body absorption (shallow coastal / quay turquoise -> deep river indigo)
    float shoreDist = abs(vWorldPos.z - uShorelineZ);
    float shallowMask = 1.0 - smoothstep(0.0, max(uShorelineWidth * 3.5, 1.0), shoreDist);
    vec3 waterBody = mix(uWaterDeepColor, uWaterShallowColor, shallowMask * 0.65 + (1.0 - fresnel) * 0.2);

    // GGX sun & moon specular glitter path (single-pass HDR sparkle)
    vec3 sunDir = normalize(uSunDirection);
    float sunVis = smoothstep(-0.04, 0.06, sunDir.y);
    float sunTight = ggxSpecular(N, V, sunDir, 0.042);
    float sunBroad = ggxSpecular(N, V, sunDir, 0.16);
    vec3 sunGlitter = uSunColor * (sunTight * 1.45 + sunBroad * 0.55) * sunVis * uSpecularGlitter;

    vec3 moonDir = normalize(uMoonDirection);
    float moonTight = ggxSpecular(N, V, moonDir, 0.055);
    float moonBroad = ggxSpecular(N, V, moonDir, 0.18);
    vec3 moonGlitter = uMoonColor * (moonTight * 0.95 + moonBroad * 0.35) * uNightFactor * 0.9;

    // Shoreline quay & wake cellular lacy foam
    float foamNoise = fbm3(vWorldPos.xz * 0.45 + vec2(t * 0.25, -t * 0.18));
    float shoreBand = 1.0 - smoothstep(0.0, max(uShorelineWidth, 0.5), shoreDist);
    float shoreFoam = smoothstep(0.36, 0.72, shoreBand * (0.65 + foamNoise * 0.65));
    float totalFoam = clamp(max(shoreFoam * 0.72, wakeFoam * (0.55 + foamNoise * 0.55)), 0.0, 1.0);
    vec3 foamColor = mix(uHorizonColor * 0.62 + vec3(0.35), vec3(0.95, 0.96, 0.98), 0.55 - 0.35 * uNightFactor);

    vec3 color = mix(waterBody, skyRefl, clamp(fresnel * 1.12, 0.06, 0.96));
    color += skylineRefl * (0.35 + 0.65 * fresnel);
    color += sunGlitter + moonGlitter;
    color = mix(color, foamColor, totalFoam);

    // Horizon-matched atmospheric distance blend (eliminates fog horizon seams 100%)
    float fogFactor = 1.0 - exp(-pow(vDistToCam * uFogDensity, 1.45));
    color = mix(color, uHorizonColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface WaterFresnelOptions {
  readonly waveScale?: number;
  readonly waveSpeed?: number;
  readonly shorelineZ?: number;
  readonly shorelineWidth?: number;
  readonly reflectors?: ReadonlyArray<{
    readonly x: number;
    readonly z: number;
    readonly width: number;
    readonly heightWeight: number;
    readonly colorHex: string;
  }>;
}

export function createWaterFresnelMaterial(options: WaterFresnelOptions = {}): THREE.ShaderMaterial {
  const reflectors: THREE.Vector4[] = [];
  const reflectorColors: THREE.Color[] = [];
  const provided = options.reflectors ?? [];
  for (let i = 0; i < 12; i++) {
    const r = provided[i];
    if (r) {
      reflectors.push(new THREE.Vector4(r.x, r.z, r.width, r.heightWeight));
      reflectorColors.push(new THREE.Color(r.colorHex));
    } else {
      reflectors.push(new THREE.Vector4(0, 0, 1, 0));
      reflectorColors.push(new THREE.Color(0x000000));
    }
  }

  const boats = [
    new THREE.Vector4(0, 0, 0, 0),
    new THREE.Vector4(0, 0, 0, 0),
    new THREE.Vector4(0, 0, 0, 0),
  ];

  const mat = new THREE.ShaderMaterial({
    vertexShader: WATER_FRESNEL_VERTEX_SHADER,
    fragmentShader: WATER_FRESNEL_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uWaveScale: { value: options.waveScale ?? 0.22 },
      uWaveSpeed: { value: options.waveSpeed ?? 1.0 },
      uSunDirection: { value: new THREE.Vector3(-0.85, 0.24, -0.45).normalize() },
      uSunColor: { value: new THREE.Color('#ffb464') },
      uMoonDirection: { value: new THREE.Vector3(0.55, 0.56, 0.62).normalize() },
      uMoonColor: { value: new THREE.Color('#9bb8eb') },
      uNightFactor: { value: 0.0 },
      uHorizonColor: { value: new THREE.Color('#f39c55') },
      uZenithColor: { value: new THREE.Color('#23345e') },
      uWaterDeepColor: { value: new THREE.Color('#10243b') },
      uWaterShallowColor: { value: new THREE.Color('#2b495f') },
      uSpecularGlitter: { value: 1.1 },
      uFogDensity: { value: 0.00054 },
      uShorelineZ: { value: options.shorelineZ ?? 0.0 },
      uShorelineWidth: { value: options.shorelineWidth ?? 3.5 },
      uReflectorCount: { value: Math.min(provided.length, 12) },
      uReflectors: { value: reflectors },
      uReflectorColors: { value: reflectorColors },
      uBoatPos: { value: boats },
    },
  });
  mat.userData.tvtCustomShader = 'WaterFresnelGLSL';
  return mat;
}

export function updateWaterUniforms(
  mat: THREE.ShaderMaterial,
  atmosphere: DiurnalAtmosphereState,
  timeSec: number,
  boats?: ReadonlyArray<readonly [number, number, number, number]>,
): void {
  const u = mat.uniforms;
  u.uTime.value = timeSec;
  (u.uSunDirection.value as THREE.Vector3).set(
    atmosphere.sunDirection[0],
    atmosphere.sunDirection[1],
    atmosphere.sunDirection[2],
  );
  (u.uSunColor.value as THREE.Color).set(atmosphere.sunColorHex);
  (u.uMoonDirection.value as THREE.Vector3).set(
    atmosphere.moonDirection[0],
    atmosphere.moonDirection[1],
    atmosphere.moonDirection[2],
  );
  (u.uMoonColor.value as THREE.Color).set(atmosphere.moonColorHex);
  u.uNightFactor.value = atmosphere.nightFactor;
  (u.uHorizonColor.value as THREE.Color).set(atmosphere.horizonColorHex);
  (u.uZenithColor.value as THREE.Color).set(atmosphere.zenithColorHex);
  (u.uWaterDeepColor.value as THREE.Color).set(atmosphere.waterDeepHex);
  (u.uWaterShallowColor.value as THREE.Color).set(atmosphere.waterShallowHex);
  u.uSpecularGlitter.value = atmosphere.specularGlitterStrength;
  u.uFogDensity.value = atmosphere.fogDensity;

  if (boats) {
    const arr = u.uBoatPos.value as THREE.Vector4[];
    for (let i = 0; i < 3; i++) {
      const b = boats[i];
      if (b) {
        arr[i].set(b[0], b[1], b[2], b[3]);
      } else {
        arr[i].set(0, 0, 0, 0);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 2. AtmosphericSkyGLSL
// Rayleigh + Henyey-Greenstein Mie solar aureole, 2-layer FBM clouds,
// stars + city horizon skyglow strictly synced to evaluateDiurnalAtmosphere.
// ---------------------------------------------------------------------------

export const ATMOSPHERIC_SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const ATMOSPHERIC_SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uMoonDirection;
  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uCloudTint;
  uniform vec3 uCityGlowColor;
  uniform float uCityGlowIntensity;
  uniform float uStarVisibility;
  uniform float uGoldenFactor;
  uniform float uCloudCoverage;

  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm4(vec2 p) {
    float sum = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      sum += amp * vnoise(p);
      p = rot * p * 2.04;
      amp *= 0.5;
    }
    return sum;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = max(dir.y, 0.0);

    // 3-stop Rayleigh vertical sky dome
    vec3 lowToMid = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, y));
    vec3 sky = mix(lowToMid, uZenithColor, smoothstep(0.18, 0.88, y));

    // Mie forward-scattering solar aureole (Henyey-Greenstein approximation)
    vec3 sunDir = normalize(uSunDirection);
    float sunVis = smoothstep(-0.08, 0.04, sunDir.y);
    float mu = max(dot(dir, sunDir), 0.0);
    float g = 0.78;
    float miePhase = (1.0 - g * g) / (4.0 * 3.14159265 * pow(max(1.0 + g * g - 2.0 * g * mu, 0.02), 1.5));
    float horizonBoost = 1.0 + uGoldenFactor * 1.35 * exp(-y * 5.0);
    sky += uSunColor * miePhase * 0.19 * horizonBoost * sunVis;

    // Crisp solar disc with soft corona halo (single-pass HDR glow)
    float sunDisc = smoothstep(0.9986, 0.99965, mu);
    float sunCorona = pow(mu, 96.0) * 0.75 + pow(mu, 16.0) * 0.22;
    sky += uSunColor * (sunDisc * 4.5 + sunCorona * (0.85 + uGoldenFactor * 0.6)) * sunVis;

    // Subtle lunar glow at night
    vec3 moonDir = normalize(uMoonDirection);
    float moonMu = max(dot(dir, moonDir), 0.0);
    float moonDisc = smoothstep(0.9992, 0.9998, moonMu);
    float moonHalo = pow(moonMu, 64.0) * 0.28;
    sky += vec3(0.75, 0.86, 1.0) * (moonDisc * 2.2 + moonHalo) * uStarVisibility;

    // 2-layer animated FBM clouds with solar silver-lining
    if (dir.y > 0.015 && uCloudCoverage > 0.01) {
      vec2 cloudUv = dir.xz / (dir.y + 0.16);
      float layer1 = fbm4(cloudUv * 0.95 + vec2(uTime * 0.008, uTime * 0.004));
      float layer2 = fbm4(cloudUv * 2.15 - vec2(uTime * 0.013, -uTime * 0.006));
      float density = smoothstep(0.54 - uCloudCoverage * 0.18, 0.84, layer1 * 0.68 + layer2 * 0.32);
      float horizonFade = smoothstep(0.015, 0.22, dir.y);
      float silverLining = pow(mu, 7.0) * 0.65 * sunVis;
      vec3 cloudColor = uCloudTint * (0.82 + layer2 * 0.22) + uSunColor * silverLining;
      sky = mix(sky, cloudColor, density * horizonFade * 0.72 * uCloudCoverage);
    }

    // Crisp procedural starfield at night
    if (uStarVisibility > 0.02 && dir.y > 0.04) {
      vec2 starGrid = floor((dir.xz / (dir.y + 0.45)) * 185.0);
      float rnd = hash21(starGrid);
      if (rnd > 0.992) {
        float twinkle = 0.6 + 0.4 * sin(uTime * (2.5 + rnd * 6.0) + rnd * 62.8);
        float starAlpha = smoothstep(0.04, 0.32, dir.y) * uStarVisibility * twinkle;
        vec3 starTint = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.93, 0.82), fract(rnd * 17.3));
        sky += starTint * starAlpha * 1.45;
      }
    }

    // Metropolitan horizon skyglow band at blue-hour / night
    float cityBand = exp(-y * 13.5) * uCityGlowIntensity;
    float azMod = 0.72 + 0.28 * sin(atan(dir.z, dir.x) * 3.0 + 0.8);
    sky += uCityGlowColor * cityBand * azMod * 0.36;

    // Exact horizon color lock below horizon plane so water reflection seam = 0
    if (dir.y < 0.0) {
      sky = mix(uHorizonColor, uHorizonColor * 0.72, clamp(-dir.y * 4.0, 0.0, 1.0));
    }

    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createAtmosphericSkyMaterial(cloudCoverage = 0.62): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: ATMOSPHERIC_SKY_VERTEX_SHADER,
    fragmentShader: ATMOSPHERIC_SKY_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uSunDirection: { value: new THREE.Vector3(-0.85, 0.24, -0.45).normalize() },
      uSunColor: { value: new THREE.Color('#ffb464') },
      uMoonDirection: { value: new THREE.Vector3(0.55, 0.56, 0.62).normalize() },
      uZenithColor: { value: new THREE.Color('#23345e') },
      uMidSkyColor: { value: new THREE.Color('#7d566d') },
      uHorizonColor: { value: new THREE.Color('#f39c55') },
      uCloudTint: { value: new THREE.Color('#ffc184') },
      uCityGlowColor: { value: new THREE.Color('#ff9d52') },
      uCityGlowIntensity: { value: 0.15 },
      uStarVisibility: { value: 0.0 },
      uGoldenFactor: { value: 0.9 },
      uCloudCoverage: { value: cloudCoverage },
    },
  });
  mat.userData.tvtCustomShader = 'AtmosphericSkyGLSL';
  return mat;
}

export function updateSkyUniforms(
  mat: THREE.ShaderMaterial,
  atmosphere: DiurnalAtmosphereState,
  timeSec: number,
): void {
  const u = mat.uniforms;
  u.uTime.value = timeSec;
  (u.uSunDirection.value as THREE.Vector3).set(
    atmosphere.sunDirection[0],
    atmosphere.sunDirection[1],
    atmosphere.sunDirection[2],
  );
  (u.uSunColor.value as THREE.Color).set(atmosphere.sunColorHex);
  (u.uMoonDirection.value as THREE.Vector3).set(
    atmosphere.moonDirection[0],
    atmosphere.moonDirection[1],
    atmosphere.moonDirection[2],
  );
  (u.uZenithColor.value as THREE.Color).set(atmosphere.zenithColorHex);
  (u.uMidSkyColor.value as THREE.Color).set(atmosphere.midSkyColorHex);
  (u.uHorizonColor.value as THREE.Color).set(atmosphere.horizonColorHex);
  (u.uCloudTint.value as THREE.Color).set(atmosphere.cloudTintHex);
  (u.uCityGlowColor.value as THREE.Color).set(atmosphere.cityGlowColorHex);
  u.uCityGlowIntensity.value = atmosphere.cityGlowIntensity;
  u.uStarVisibility.value = atmosphere.starVisibility;
  u.uGoldenFactor.value = atmosphere.goldenFactor;
}

// ---------------------------------------------------------------------------
// 3. InteriorParallaxGLSL
// Tangent-space ray-box 5-plane interior room mapping w/ seeded Kelvin warmth,
// drapes, ceiling cove/downlights, occupancy mask, Schlick Fresnel F0=0.06
// exterior reflection, and physical mullion masking.
// ---------------------------------------------------------------------------

export const INTERIOR_PARALLAX_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewTangent;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;

    vec3 N = normalize(mat3(modelMatrix) * normal);
    vWorldNormal = N;

    // Deterministic architectural tangent basis (works without precomputed geometry tangents)
    vec3 refUp = abs(N.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 T = normalize(cross(refUp, N));
    vec3 B = cross(N, T);

    vec3 viewWorld = normalize(wp.xyz - cameraPosition);
    vViewTangent = vec3(dot(viewWorld, T), dot(viewWorld, B), dot(viewWorld, N));

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const INTERIOR_PARALLAX_FRAGMENT_SHADER = /* glsl */ `
  uniform vec2 uGridScale;
  uniform float uRoomDepth;
  uniform float uSeed;
  uniform float uOccupancyRatio;
  uniform float uNightWarmth;
  uniform float uMullionWidth;
  uniform float uTransomWidth;
  uniform vec3 uMullionColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uZenithColor;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uOverlayTint;
  uniform float uOverlayStrength;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewTangent;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7) + uSeed * 0.13);
    p += dot(p, p + 19.19);
    return fract(p.x * p.y);
  }

  vec3 kelvinPalette(float t) {
    // 2700K cozy amber -> 3400K champagne -> 4500K crisp architectural white
    vec3 warm2700 = vec3(1.00, 0.72, 0.42);
    vec3 mid3400 = vec3(1.00, 0.85, 0.65);
    vec3 crisp4500 = vec3(0.92, 0.94, 1.00);
    return t < 0.5 ? mix(warm2700, mid3400, t * 2.0) : mix(mid3400, crisp4500, (t - 0.5) * 2.0);
  }

  void main() {
    vec2 scaled = vUv * uGridScale;
    vec2 roomId = floor(scaled);
    vec2 cellUv = fract(scaled);

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float NdotV = max(dot(N, V), 0.001);

    // Physical exterior curtain-wall mullions & slab spandrel band
    bool isMullion =
      cellUv.x < uMullionWidth ||
      cellUv.x > (1.0 - uMullionWidth) ||
      cellUv.y < uTransomWidth ||
      cellUv.y > (1.0 - uTransomWidth);
    bool isSpandrel = cellUv.y < 0.14;

    vec3 sunDir = normalize(uSunDirection);
    float diff = max(dot(N, sunDir), 0.0);

    // Schlick Fresnel F0 = 0.06 for architectural Low-E glass
    float fresnel = 0.06 + 0.94 * pow(1.0 - NdotV, 5.0);
    vec3 R = reflect(-V, N);
    vec3 envRefl = mix(uHorizonColor, uZenithColor, pow(clamp(R.y, 0.0, 1.0), 0.55));
    vec3 H = normalize(V + sunDir);
    float sunSpec = pow(max(dot(N, H), 0.0), 92.0) * smoothstep(-0.02, 0.08, sunDir.y);
    vec3 extReflection = envRefl * 0.92 + uSunColor * sunSpec * 1.4;

    vec3 finalCol = vec3(0.0);

    if (isMullion) {
      finalCol = uMullionColor * (0.38 + diff * 0.75) + uHorizonColor * 0.08;
    } else if (isSpandrel) {
      vec3 spandrelBase = vec3(0.09, 0.11, 0.14);
      finalCol = mix(spandrelBase, extReflection, clamp(fresnel * 0.85, 0.12, 0.78));
    } else {
      // Normalize UV inside clear glazing opening
      vec2 winUv = vec2(
        (cellUv.x - uMullionWidth) / max(1.0 - 2.0 * uMullionWidth, 0.01),
        (cellUv.y - 0.14) / max(0.86 - uTransomWidth, 0.01)
      );

      float rSeed1 = hash21(roomId);
      float rSeed2 = hash21(roomId + vec2(17.3, 41.7));
      float rSeed3 = hash21(roomId + vec2(83.1, 11.9));

      // Occupancy threshold responds organically to dusk/night progression
      float effectiveOcc = clamp(uOccupancyRatio * (0.35 + 0.85 * uNightWarmth), 0.08, 0.96);
      float roomLit = smoothstep(1.0 - effectiveOcc - 0.08, 1.0 - effectiveOcc + 0.08, rSeed1);
      vec3 lightKelvin = kelvinPalette(rSeed2);

      // Exact tangent-space ray-box 5-plane intersection
      vec3 rd = normalize(vViewTangent);
      // Ensure ray enters room along -Z in tangent space
      float rz = min(rd.z, -0.08);
      vec3 ro = vec3(winUv.x, winUv.y, 0.0);
      vec3 ray = vec3(rd.x, rd.y, rz);

      float tx = ray.x > 0.0 ? (1.0 - ro.x) / max(ray.x, 1e-4) : -ro.x / min(ray.x, -1e-4);
      float ty = ray.y > 0.0 ? (1.0 - ro.y) / max(ray.y, 1e-4) : -ro.y / min(ray.y, -1e-4);
      float tz = -uRoomDepth / ray.z;
      float tHit = min(min(tx, ty), tz);
      vec3 hit = ro + ray * tHit;
      float depthNorm = clamp(-hit.z / max(uRoomDepth, 0.01), 0.0, 1.0);

      vec3 interior = vec3(0.0);
      if (tz <= tx && tz <= ty) {
        // Back wall: travertine/plaster wash + framed art + sofa silhouette band
        float wallWash = 0.55 + 0.45 * smoothstep(0.0, 0.95, hit.y);
        vec3 wallBase = mix(vec3(0.24, 0.21, 0.18), vec3(0.42, 0.37, 0.31), rSeed3);
        float artFrame =
          step(0.32, hit.x) * step(hit.x, 0.68) * step(0.42, hit.y) * step(hit.y, 0.78);
        float sofaBand = 1.0 - smoothstep(0.18, 0.28, hit.y);
        wallBase = mix(wallBase, vec3(0.14, 0.13, 0.15), artFrame * 0.42);
        wallBase = mix(wallBase, vec3(0.11, 0.10, 0.09), sofaBand * 0.55);
        interior = wallBase * wallWash;
      } else if (ty <= tx && ty <= tz) {
        if (ray.y > 0.0) {
          // Ceiling: perimeter cove glow + 2 recessed warm architectural downlights
          float cove = smoothstep(0.36, 0.48, max(abs(hit.x - 0.5), abs(depthNorm - 0.5)));
          float d1 = length(vec2(hit.x - 0.30, depthNorm - 0.48));
          float d2 = length(vec2(hit.x - 0.70, depthNorm - 0.48));
          float downlights = smoothstep(0.13, 0.03, d1) + smoothstep(0.13, 0.03, d2);
          interior = vec3(0.36, 0.33, 0.30) + vec3(0.85) * (cove * 0.65 + downlights * 1.65);
        } else {
          // Floor: smoked oak planks + reflected overhead glow pool
          float centerPool = smoothstep(0.65, 0.1, length(vec2(hit.x - 0.5, depthNorm - 0.5)));
          interior = vec3(0.16, 0.12, 0.09) * (0.65 + centerPool * 0.75);
        }
      } else {
        // Left / right side walls with smooth light falloff
        float grad = 0.45 + 0.55 * hit.y;
        interior = vec3(0.28, 0.25, 0.22) * grad;
      }

      // Depth occlusion + seeded interior illumination intensity
      float depthAo = 1.0 - depthNorm * 0.38;
      float brightness = mix(0.14, 1.28 * (0.45 + 0.85 * uNightWarmth), roomLit);
      interior *= lightKelvin * brightness * depthAo;

      // Sheer architectural drapes framing window edges
      float drapeWidth = 0.08 + rSeed3 * 0.16;
      float drapeMask = smoothstep(drapeWidth, 0.0, winUv.x) + smoothstep(1.0 - drapeWidth, 1.0, winUv.x);
      float drapeFold = 0.78 + 0.22 * sin(winUv.x * 78.0);
      vec3 drapeCol = mix(vec3(0.18, 0.16, 0.15), lightKelvin * 0.62, roomLit * 0.65) * drapeFold;
      interior = mix(interior, drapeCol, clamp(drapeMask * 0.68, 0.0, 0.78));

      // Analytic interior overlay tint (lives behind glass mullions, never exterior neon brick!)
      if (uOverlayStrength > 0.001) {
        interior = mix(interior, uOverlayTint * (0.55 + 0.65 * (1.0 - depthNorm)), uOverlayStrength);
      }

      // Composite interior transmission + Schlick exterior reflection
      vec3 glassTint = vec3(0.84, 0.90, 0.95);
      finalCol = mix(interior * glassTint, extReflection, clamp(fresnel * (1.0 - roomLit * 0.28 * uNightWarmth), 0.06, 0.92));
    }

    gl_FragColor = vec4(finalCol, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface InteriorParallaxOptions {
  readonly gridCols?: number;
  readonly gridRows?: number;
  readonly roomDepth?: number;
  readonly seed?: number;
  readonly occupancyRatio?: number;
  readonly mullionWidth?: number;
  readonly transomWidth?: number;
  readonly mullionColorHex?: string;
}

export function createInteriorParallaxMaterial(
  options: InteriorParallaxOptions = {},
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: INTERIOR_PARALLAX_VERTEX_SHADER,
    fragmentShader: INTERIOR_PARALLAX_FRAGMENT_SHADER,
    uniforms: {
      uGridScale: { value: new THREE.Vector2(options.gridCols ?? 6, options.gridRows ?? 12) },
      uRoomDepth: { value: options.roomDepth ?? 0.68 },
      uSeed: { value: options.seed ?? 42 },
      uOccupancyRatio: { value: options.occupancyRatio ?? 0.68 },
      uNightWarmth: { value: 0.72 },
      uMullionWidth: { value: options.mullionWidth ?? 0.045 },
      uTransomWidth: { value: options.transomWidth ?? 0.04 },
      uMullionColor: { value: new THREE.Color(options.mullionColorHex ?? '#2b241d') },
      uHorizonColor: { value: new THREE.Color('#f39c55') },
      uZenithColor: { value: new THREE.Color('#23345e') },
      uSunDirection: { value: new THREE.Vector3(-0.85, 0.24, -0.45).normalize() },
      uSunColor: { value: new THREE.Color('#ffb464') },
      uOverlayTint: { value: new THREE.Color('#d4a853') },
      uOverlayStrength: { value: 0.0 },
    },
  });
  mat.userData.tvtCustomShader = 'InteriorParallaxGLSL';
  return mat;
}

export function updateInteriorParallaxUniforms(
  mat: THREE.ShaderMaterial,
  atmosphere: DiurnalAtmosphereState,
  overlay?: { readonly tintHex?: string; readonly strength?: number },
): void {
  const u = mat.uniforms;
  u.uNightWarmth.value = atmosphere.interiorWarmthFactor;
  (u.uHorizonColor.value as THREE.Color).set(atmosphere.horizonColorHex);
  (u.uZenithColor.value as THREE.Color).set(atmosphere.zenithColorHex);
  (u.uSunDirection.value as THREE.Vector3).set(
    atmosphere.sunDirection[0],
    atmosphere.sunDirection[1],
    atmosphere.sunDirection[2],
  );
  (u.uSunColor.value as THREE.Color).set(atmosphere.sunColorHex);
  if (overlay) {
    if (overlay.tintHex) {
      (u.uOverlayTint.value as THREE.Color).set(overlay.tintHex);
    }
    if (overlay.strength !== undefined) {
      u.uOverlayStrength.value = overlay.strength;
    }
  }
}

// ---------------------------------------------------------------------------
// 4. SectionCutawayGLSL
// Smooth floor/axis clipping with solid architectural wall poche cap +
// warm brushed-brass cut-edge bevel rim (eliminates hollow paper cutaways).
// ---------------------------------------------------------------------------

export const SECTION_CUTAWAY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const SECTION_CUTAWAY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec4 uClipPlane;
  uniform float uCutEnabled;
  uniform float uRimWidth;
  uniform vec3 uBaseColor;
  uniform vec3 uPocheColor;
  uniform vec3 uRimColor;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uAmbientColor;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;

  void main() {
    // Signed distance to clipping plane (positive = kept, negative = clipped)
    float clipDist = dot(vWorldPos, uClipPlane.xyz) + uClipPlane.w;
    if (uCutEnabled > 0.5 && clipDist < 0.0) {
      discard;
    }

    vec3 N = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDirection);

    float rimMask = uCutEnabled > 0.5 ? (1.0 - smoothstep(0.0, max(uRimWidth, 0.02), clipDist)) : 0.0;

    vec3 col = vec3(0.0);
    if (!gl_FrontFacing && uCutEnabled > 0.5) {
      // Solid architectural section poche fill with subtle drafting grain
      float hatch = 0.94 + 0.06 * sin((vWorldPos.x + vWorldPos.z) * 16.0);
      vec3 poche = uPocheColor * hatch;
      col = mix(poche, uRimColor * 1.15, rimMask * 0.9);
    } else {
      float diff = max(dot(N, L), 0.0);
      vec3 H = normalize(V + L);
      float spec = pow(max(dot(N, H), 0.0), 36.0) * 0.22;
      float hemi = 0.5 + 0.5 * N.y;

      vec3 lit = uBaseColor * (uAmbientColor * (0.45 + 0.45 * hemi) + uSunColor * diff * 0.85) + uSunColor * spec;
      // Crisp brushed-brass architectural bevel highlight right along the section cut
      col = mix(lit, uRimColor * 1.25, rimMask);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface SectionCutawayOptions {
  readonly baseColorHex?: string;
  readonly pocheColorHex?: string;
  readonly rimColorHex?: string;
  readonly rimWidth?: number;
  readonly cutHeight?: number;
  readonly cutEnabled?: boolean;
}

export function createSectionCutawayMaterial(
  options: SectionCutawayOptions = {},
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: SECTION_CUTAWAY_VERTEX_SHADER,
    fragmentShader: SECTION_CUTAWAY_FRAGMENT_SHADER,
    uniforms: {
      // Plane equation: dot(P, (0, -1, 0)) + cutHeight >= 0  <=>  P.y <= cutHeight
      uClipPlane: { value: new THREE.Vector4(0, -1, 0, options.cutHeight ?? 1000) },
      uCutEnabled: { value: options.cutEnabled ? 1.0 : 0.0 },
      uRimWidth: { value: options.rimWidth ?? 0.16 },
      uBaseColor: { value: new THREE.Color(options.baseColorHex ?? '#dfd5c3') },
      uPocheColor: { value: new THREE.Color(options.pocheColorHex ?? '#262930') },
      uRimColor: { value: new THREE.Color(options.rimColorHex ?? '#d6ab67') },
      uSunDirection: { value: new THREE.Vector3(-0.7, 0.55, -0.45).normalize() },
      uSunColor: { value: new THREE.Color('#ffe0b5') },
      uAmbientColor: { value: new THREE.Color('#8ba3c7') },
    },
  });
  mat.userData.tvtCustomShader = 'SectionCutawayGLSL';
  return mat;
}

export function updateSectionCutawayUniforms(
  mat: THREE.ShaderMaterial,
  cutHeight: number,
  enabled: boolean,
  axisNormal?: readonly [number, number, number],
): void {
  const plane = mat.uniforms.uClipPlane.value as THREE.Vector4;
  if (axisNormal) {
    plane.set(axisNormal[0], axisNormal[1], axisNormal[2], cutHeight);
  } else {
    plane.set(0, -1, 0, cutHeight);
  }
  mat.uniforms.uCutEnabled.value = enabled ? 1.0 : 0.0;
}

// ---------------------------------------------------------------------------
// 5. VolumetricFieldGLSL
// Multi-mode shader: Fresnel energy/cyber barriers, Von Mises FEA stress
// colormaps w/ pulsing yield contours, CFD/optical streamline ribbons, plasma.
// ---------------------------------------------------------------------------

export type VolumetricFieldMode =
  | 'fresnel-barrier'
  | 'von-mises-fea'
  | 'streamline-ribbon'
  | 'tokamak-plasma';

const FIELD_MODE_INDEX: Readonly<Record<VolumetricFieldMode, number>> = {
  'fresnel-barrier': 0,
  'von-mises-fea': 1,
  'streamline-ribbon': 2,
  'tokamak-plasma': 3,
};

export const VOLUMETRIC_FIELD_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const VOLUMETRIC_FIELD_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform int uFieldMode;
  uniform vec3 uPrimaryColor;
  uniform vec3 uAccentColor;
  uniform float uOpacity;
  uniform float uStressScale;
  uniform vec3 uPulseOrigin;
  uniform float uPulseRadius;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec2 vUv;

  // Perceptually smooth engineering Von Mises stress palette (sapphire -> teal -> amber -> crimson)
  vec3 vonMisesPalette(float t) {
    t = clamp(t, 0.0, 1.0);
    vec3 c0 = vec3(0.08, 0.24, 0.62);
    vec3 c1 = vec3(0.06, 0.68, 0.62);
    vec3 c2 = vec3(0.95, 0.72, 0.14);
    vec3 c3 = vec3(0.94, 0.16, 0.18);
    if (t < 0.35) return mix(c0, c1, t / 0.35);
    if (t < 0.72) return mix(c1, c2, (t - 0.35) / 0.37);
    return mix(c2, c3, (t - 0.72) / 0.28);
  }

  float hexLattice(vec2 p) {
    p *= 10.0;
    vec2 r = vec2(1.0, 1.7320508);
    vec2 h = r * 0.5;
    vec2 a = mod(p, r) - h;
    vec2 b = mod(p - h, r) - h;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    float edge = max(abs(gv.x), dot(abs(gv), normalize(r)));
    return smoothstep(0.42, 0.49, edge);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - abs(dot(N, V)), 2.4);

    vec3 col = uPrimaryColor;
    float alpha = uOpacity;

    if (uFieldMode == 0) {
      // Fresnel cyber / energy containment barrier with hex lattice & shockwave pulse
      float grid = hexLattice(vUv * 2.5);
      float distPulse = abs(length(vWorldPos - uPulseOrigin) - uPulseRadius);
      float shock = exp(-distPulse * distPulse * 1.4);
      float scan = 0.5 + 0.5 * sin(vWorldPos.y * 4.5 - uTime * 3.2);
      col = mix(uPrimaryColor, uAccentColor, fresnel * 0.75 + shock * 0.9);
      col *= 0.85 + grid * 0.95 + shock * 1.85;
      alpha = clamp((fresnel * 0.75 + grid * 0.25 + shock * 0.65 + scan * 0.08) * uOpacity, 0.06, 0.95);
    } else if (uFieldMode == 1) {
      // Von Mises FEA continuous stress field with pulsing yield iso-contours
      float stress = clamp(
        (0.5 + 0.5 * sin(vUv.x * 6.28318 + 0.6) * cos(vUv.y * 3.14159)) * uStressScale,
        0.0,
        1.0
      );
      float contour = smoothstep(0.88, 0.98, abs(sin(stress * 31.4159)));
      float yieldPulse = smoothstep(0.76, 0.96, stress) * (0.65 + 0.35 * sin(uTime * 5.2));
      col = vonMisesPalette(stress) + vec3(1.0, 0.94, 0.82) * (contour * 0.38 + yieldPulse * 0.45);
      alpha = clamp(uOpacity * (0.72 + fresnel * 0.28), 0.2, 1.0);
    } else if (uFieldMode == 2) {
      // Animated optical / CFD streamline velocity ribbon
      float flow = fract(vUv.x * 3.0 - uTime * 1.35);
      float head = smoothstep(0.0, 0.75, flow) * smoothstep(1.0, 0.84, flow);
      float edgeTaper = sin(vUv.y * 3.14159);
      col = mix(uPrimaryColor, uAccentColor, head) * (0.75 + head * 1.55);
      alpha = clamp(edgeTaper * (0.28 + head * 0.72) * uOpacity, 0.0, 0.95);
    } else {
      // Helical magnetic-confinement tokamak plasma filaments
      float helix1 = 0.5 + 0.5 * sin(vUv.x * 25.1327 + vUv.y * 12.566 - uTime * 3.6);
      float helix2 = 0.5 + 0.5 * sin(vUv.x * 37.699 - vUv.y * 18.849 + uTime * 4.8);
      float core = pow(helix1 * 0.6 + helix2 * 0.4, 1.6);
      col = mix(uPrimaryColor, uAccentColor, core) * (1.1 + core * 1.6 + fresnel * 0.8);
      alpha = clamp((0.35 + fresnel * 0.55 + core * 0.45) * uOpacity, 0.08, 0.96);
    }

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface VolumetricFieldOptions {
  readonly mode?: VolumetricFieldMode;
  readonly primaryColorHex?: string;
  readonly accentColorHex?: string;
  readonly opacity?: number;
  readonly stressScale?: number;
  readonly additive?: boolean;
}

export function createVolumetricFieldMaterial(
  options: VolumetricFieldOptions = {},
): THREE.ShaderMaterial {
  const mode = options.mode ?? 'fresnel-barrier';
  const isAdditive = options.additive ?? (mode === 'tokamak-plasma' || mode === 'streamline-ribbon');

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: mode === 'von-mises-fea',
    side: THREE.DoubleSide,
    blending: isAdditive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: VOLUMETRIC_FIELD_VERTEX_SHADER,
    fragmentShader: VOLUMETRIC_FIELD_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uFieldMode: { value: FIELD_MODE_INDEX[mode] },
      uPrimaryColor: { value: new THREE.Color(options.primaryColorHex ?? '#2dd4bf') },
      uAccentColor: { value: new THREE.Color(options.accentColorHex ?? '#f59e0b') },
      uOpacity: { value: options.opacity ?? 0.85 },
      uStressScale: { value: options.stressScale ?? 1.0 },
      uPulseOrigin: { value: new THREE.Vector3(0, 0, 0) },
      uPulseRadius: { value: 0.0 },
    },
  });
  mat.userData.tvtCustomShader = `VolumetricFieldGLSL:${mode}`;
  return mat;
}

export function updateVolumetricFieldUniforms(
  mat: THREE.ShaderMaterial,
  timeSec: number,
  opts?: {
    readonly mode?: VolumetricFieldMode;
    readonly stressScale?: number;
    readonly pulseRadius?: number;
    readonly pulseOrigin?: readonly [number, number, number];
  },
): void {
  const u = mat.uniforms;
  u.uTime.value = timeSec;
  if (opts?.mode) {
    u.uFieldMode.value = FIELD_MODE_INDEX[opts.mode];
  }
  if (opts?.stressScale !== undefined) {
    u.uStressScale.value = opts.stressScale;
  }
  if (opts?.pulseRadius !== undefined) {
    u.uPulseRadius.value = opts.pulseRadius;
  }
  if (opts?.pulseOrigin) {
    (u.uPulseOrigin.value as THREE.Vector3).set(
      opts.pulseOrigin[0],
      opts.pulseOrigin[1],
      opts.pulseOrigin[2],
    );
  }
}

// ---------------------------------------------------------------------------
// 6. CausticWaterGLSL
// Animated dual-layer Voronoi refractive caustics for rooftop infinity pools,
// podium reflection basins, and coastal resort coves.
// ---------------------------------------------------------------------------

export const CAUSTIC_WATER_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const CAUSTIC_WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uScale;
  uniform vec3 uPoolDeepColor;
  uniform vec3 uPoolShallowColor;
  uniform vec3 uCausticColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform float uCausticIntensity;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float voronoiCaustic(vec2 p, float t) {
    vec2 n = floor(p);
    vec2 f = fract(p);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash22(n + g);
        o = 0.5 + 0.42 * sin(t + 6.2831 * o);
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    return pow(1.0 - clamp(sqrt(d2) - sqrt(d1), 0.0, 1.0), 4.5);
  }

  void main() {
    vec2 p = vWorldPos.xz * uScale;
    float t = uTime * 1.15;

    // Dual counter-drifting Voronoi layers with subtle RGB chromatic dispersion
    float cR = min(
      voronoiCaustic(p + vec2(t * 0.18, -t * 0.12) + vec2(0.03, 0.0), t),
      voronoiCaustic(p * 1.32 - vec2(t * 0.14, t * 0.16), t * 1.2)
    );
    float cG = min(
      voronoiCaustic(p + vec2(t * 0.18, -t * 0.12), t),
      voronoiCaustic(p * 1.32 - vec2(t * 0.14, t * 0.16), t * 1.2)
    );
    float cB = min(
      voronoiCaustic(p + vec2(t * 0.18, -t * 0.12) - vec2(0.03, 0.02), t),
      voronoiCaustic(p * 1.32 - vec2(t * 0.14, t * 0.16), t * 1.2)
    );

    vec3 causticRgb = vec3(cR, cG, cB) * uCausticColor * uCausticIntensity * 1.65;

    // Subtle submerged tile mosaic hint
    vec2 tileUv = fract(vWorldPos.xz * 2.4);
    float grout = step(0.04, tileUv.x) * step(0.04, tileUv.y);
    float radialDepth = clamp(length(vUv - vec2(0.5)) * 1.65, 0.0, 1.0);
    vec3 poolBase = mix(uPoolDeepColor, uPoolShallowColor, radialDepth) * (0.92 + 0.08 * grout);

    vec3 N = normalize(vWorldNormal + vec3((cR - cB) * 0.25, 0.0, (cG - cB) * 0.25));
    vec3 V = normalize(cameraPosition - vWorldPos);
    float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.001), 5.0);

    vec3 L = normalize(uSunDirection);
    vec3 H = normalize(V + L);
    float spec = pow(max(dot(N, H), 0.0), 110.0) * smoothstep(-0.02, 0.08, L.y);

    vec3 color = mix(poolBase + causticRgb, uHorizonColor * 0.95, clamp(fresnel * 0.72, 0.05, 0.78));
    color += uSunColor * spec * 1.35;

    gl_FragColor = vec4(color, 0.94);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface CausticWaterOptions {
  readonly scale?: number;
  readonly poolDeepHex?: string;
  readonly poolShallowHex?: string;
  readonly causticColorHex?: string;
  readonly causticIntensity?: number;
}

export function createCausticWaterMaterial(
  options: CausticWaterOptions = {},
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    vertexShader: CAUSTIC_WATER_VERTEX_SHADER,
    fragmentShader: CAUSTIC_WATER_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: options.scale ?? 0.65 },
      uPoolDeepColor: { value: new THREE.Color(options.poolDeepHex ?? '#0c4a6e') },
      uPoolShallowColor: { value: new THREE.Color(options.poolShallowHex ?? '#1e7b9c') },
      uCausticColor: { value: new THREE.Color(options.causticColorHex ?? '#9ef0ff') },
      uHorizonColor: { value: new THREE.Color('#f39c55') },
      uSunDirection: { value: new THREE.Vector3(-0.85, 0.24, -0.45).normalize() },
      uSunColor: { value: new THREE.Color('#ffb464') },
      uCausticIntensity: { value: options.causticIntensity ?? 1.0 },
    },
  });
  mat.userData.tvtCustomShader = 'CausticWaterGLSL';
  return mat;
}

export function updateCausticWaterUniforms(
  mat: THREE.ShaderMaterial,
  atmosphere: DiurnalAtmosphereState,
  timeSec: number,
): void {
  const u = mat.uniforms;
  u.uTime.value = timeSec;
  (u.uHorizonColor.value as THREE.Color).set(atmosphere.horizonColorHex);
  (u.uSunDirection.value as THREE.Vector3).set(
    atmosphere.sunDirection[0],
    atmosphere.sunDirection[1],
    atmosphere.sunDirection[2],
  );
  (u.uSunColor.value as THREE.Color).set(atmosphere.sunColorHex);
  u.uCausticIntensity.value = 0.72 + 0.55 * (1 - atmosphere.nightFactor);
}
