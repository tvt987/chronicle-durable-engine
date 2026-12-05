import * as THREE from 'three';

export const PACKET_STREAM_BUS_VERTEX_SHADER = /* glsl */ `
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

export const PACKET_STREAM_BUS_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uDirection;
  uniform float uMode;
  uniform float uOpacity;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  vec3 modePrimary(float m) {
    if (m < 0.5) return vec3(0.08, 0.78, 0.56);
    if (m < 1.5) return vec3(0.95, 0.78, 0.34);
    if (m < 2.5) return vec3(0.96, 0.56, 0.14);
    return vec3(0.95, 0.20, 0.26);
  }

  vec3 modeCore(float m) {
    if (m < 0.5) return vec3(0.62, 1.00, 0.88);
    if (m < 1.5) return vec3(1.00, 0.95, 0.74);
    if (m < 2.5) return vec3(1.00, 0.84, 0.48);
    return vec3(1.00, 0.65, 0.65);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - abs(dot(N, V)), 2.0);

    float travel = vUv.x * 6.0 - uTime * uSpeed * uDirection;
    float p1 = fract(travel);
    float packet1 = smoothstep(0.0, 0.25, p1) * smoothstep(0.62, 0.28, p1);
    float p2 = fract(travel * 2.0 + 0.37);
    float packet2 = smoothstep(0.0, 0.2, p2) * smoothstep(0.45, 0.22, p2);

    float coreStripe = 1.0 - abs(vUv.y - 0.5) * 2.0;
    coreStripe = pow(clamp(coreStripe, 0.0, 1.0), 1.4);

    vec3 baseCol = modePrimary(uMode);
    vec3 hotCol = modeCore(uMode);
    float pulse = clamp(packet1 * 1.15 + packet2 * 0.55, 0.0, 1.4);

    vec3 col = mix(baseCol * 0.42, hotCol, clamp(pulse * 0.72 + coreStripe * 0.22, 0.0, 1.0));
    col += baseCol * fresnel * 0.65;
    float alpha = clamp((0.32 + pulse * 0.58 + fresnel * 0.24) * uOpacity, 0.12, 0.96);

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createPacketStreamBusMaterial(options?: {
  speed?: number;
  direction?: number;
  mode?: number;
  opacity?: number;
}): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: PACKET_STREAM_BUS_VERTEX_SHADER,
    fragmentShader: PACKET_STREAM_BUS_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: options?.speed ?? 1.45 },
      uDirection: { value: options?.direction ?? 1.0 },
      uMode: { value: options?.mode ?? 0.0 },
      uOpacity: { value: options?.opacity ?? 0.92 },
    },
  });
  mat.userData.tvtCustomShader = 'PacketStreamBusGLSL';
  return mat;
}

export const SAGA_ROLLBACK_WAVE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uWaveMode;
  uniform float uDirection;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float ripple = sin(uv.x * 18.8495 - uTime * 3.4 * uDirection) * 0.035;
    float amp = uWaveMode > 1.5 ? 1.55 : 0.65;
    pos.y += ripple * amp * sin(uv.y * 3.14159);
    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const SAGA_ROLLBACK_WAVE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uWaveMode;
  uniform float uDirection;
  uniform float uIntensity;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    float wavePos = fract(uTime * 0.42 * (uDirection < 0.0 ? -1.0 : 1.0));
    float d = abs(vUv.x - wavePos);
    d = min(d, 1.0 - d);
    float crest = exp(-d * d * 42.0);

    float scanLines = 0.5 + 0.5 * sin(vUv.x * 96.0 - uTime * 6.0 * uDirection);
    float verticalFade = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159);
    float edgeGlow = pow(1.0 - abs(vUv.y - 0.5) * 2.0, 0.7);

    vec3 col;
    if (uWaveMode < 0.5) {
      col = mix(vec3(0.06, 0.56, 0.44), vec3(0.45, 0.98, 0.80), crest);
    } else if (uWaveMode < 1.5) {
      col = mix(vec3(0.76, 0.58, 0.22), vec3(1.00, 0.92, 0.62), crest);
    } else if (uWaveMode < 2.5) {
      col = mix(vec3(0.88, 0.42, 0.08), vec3(1.00, 0.82, 0.36), crest);
    } else {
      col = mix(vec3(0.84, 0.14, 0.20), vec3(1.00, 0.54, 0.46), crest);
    }

    col *= 0.85 + scanLines * 0.35 + crest * 0.9;
    float alpha = verticalFade * edgeGlow * (0.14 + crest * 0.58) * uIntensity;
    gl_FragColor = vec4(col, clamp(alpha, 0.04, 0.88));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSagaRollbackWaveMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: SAGA_ROLLBACK_WAVE_VERTEX_SHADER,
    fragmentShader: SAGA_ROLLBACK_WAVE_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uWaveMode: { value: 0.0 },
      uDirection: { value: 1.0 },
      uIntensity: { value: 0.75 },
    },
  });
  mat.userData.tvtCustomShader = 'SagaRollbackWaveGLSL';
  return mat;
}

export const EVENT_TAPE_SPINE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const EVENT_TAPE_SPINE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uTampered;
  uniform float uTamperPos;
  uniform float uDaylightFactor;
  uniform float uEventFill;

  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  void main() {
    float cellCount = 24.0;
    float cellX = vUv.x * cellCount;
    float cellId = floor(cellX);
    float f = fract(cellX);

    float borderX = smoothstep(0.04, 0.09, f) * smoothstep(0.96, 0.91, f);
    float borderY = smoothstep(0.08, 0.15, vUv.y) * smoothstep(0.92, 0.85, vUv.y);
    float frameMask = borderX * borderY;

    float bitRow = floor(vUv.y * 6.0);
    float bitVal = step(0.42, hash11(cellId * 13.7 + bitRow * 7.1));
    float sweep = exp(-pow(fract(vUv.x - uTime * 0.18) - 0.5, 2.0) * 32.0);
    float activeCell = step(vUv.x, max(0.18, uEventFill));

    vec3 baseSlate = mix(vec3(0.06, 0.08, 0.10), vec3(0.18, 0.21, 0.24), uDaylightFactor);
    vec3 brassLine = vec3(0.76, 0.60, 0.30);
    vec3 emeraldSig = vec3(0.10, 0.76, 0.56);
    vec3 goldSig = vec3(0.92, 0.72, 0.28);

    vec3 cellCol = mix(baseSlate, mix(emeraldSig, goldSig, mod(cellId, 2.0) * 0.45), activeCell * (0.28 + bitVal * 0.38));
    cellCol += emeraldSig * sweep * 0.45 * activeCell;

    if (uTampered > 0.5) {
      float breachMask = smoothstep(uTamperPos - 0.04, uTamperPos + 0.02, vUv.x);
      float alarmPulse = 0.65 + 0.35 * sin(uTime * 8.5 - vUv.x * 24.0);
      vec3 crimson = vec3(0.96, 0.18, 0.24) * alarmPulse;
      cellCol = mix(cellCol, crimson, breachMask * 0.88);
    }

    vec3 finalCol = mix(brassLine * (0.55 + 0.25 * uDaylightFactor), cellCol, frameMask);
    gl_FragColor = vec4(finalCol, 0.96);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createEventTapeSpineMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: false,
    vertexShader: EVENT_TAPE_SPINE_VERTEX_SHADER,
    fragmentShader: EVENT_TAPE_SPINE_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uTampered: { value: 0.0 },
      uTamperPos: { value: 0.38 },
      uDaylightFactor: { value: 0.0 },
      uEventFill: { value: 0.85 },
    },
  });
  mat.userData.tvtCustomShader = 'EventTapeSpineGLSL';
  return mat;
}

export const IDEMPOTENCY_FENCE_VERTEX_SHADER = /* glsl */ `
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

export const IDEMPOTENCY_FENCE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uFenceMode;
  uniform float uShockProgress;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  float hexEdge(vec2 p) {
    p *= 8.5;
    vec2 r = vec2(1.0, 1.7320508);
    vec2 h = r * 0.5;
    vec2 a = mod(p, r) - h;
    vec2 b = mod(p - h, r) - h;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    float d = max(abs(gv.x), dot(abs(gv), normalize(r)));
    return smoothstep(0.41, 0.49, d);
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - abs(dot(N, V)), 1.9);

    float hex = hexEdge(vUv * vec2(1.4, 1.2));
    float distCenter = length((vUv - vec2(0.5)) * vec2(1.2, 1.0));
    float shockRing = exp(-pow(distCenter - uShockProgress * 0.72, 2.0) * 65.0) * (1.0 - uShockProgress * 0.75);
    float scan = 0.5 + 0.5 * sin(vUv.y * 28.0 - uTime * 3.0);

    vec3 primary;
    vec3 accent;
    if (uFenceMode < 0.5) {
      primary = vec3(0.08, 0.74, 0.54);
      accent = vec3(0.84, 0.70, 0.34);
    } else if (uFenceMode < 1.5) {
      primary = vec3(0.92, 0.72, 0.26);
      accent = vec3(1.00, 0.94, 0.72);
    } else {
      primary = vec3(0.96, 0.20, 0.26);
      accent = vec3(1.00, 0.68, 0.32);
    }

    float borderFrame = 1.0 - smoothstep(0.03, 0.08, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
    vec3 col = mix(primary, accent, clamp(fresnel * 0.6 + shockRing * 0.9 + borderFrame * 0.5, 0.0, 1.0));
    col *= 0.8 + hex * 0.95 + shockRing * 1.45;
    float alpha = clamp(0.14 + fresnel * 0.34 + hex * 0.26 + shockRing * 0.55 + borderFrame * 0.42 + scan * 0.06, 0.08, 0.92);

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createIdempotencyFenceMaterial(): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: IDEMPOTENCY_FENCE_VERTEX_SHADER,
    fragmentShader: IDEMPOTENCY_FENCE_FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uFenceMode: { value: 0.0 },
      uShockProgress: { value: 0.35 },
    },
  });
  mat.userData.tvtCustomShader = 'IdempotencyFenceGLSL';
  return mat;
}
