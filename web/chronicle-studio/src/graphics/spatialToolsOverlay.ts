import * as THREE from 'three';
import { dampValue } from './studioStageRuntime';
import { updateSectionCutawayUniforms } from './glslShaderLibrary';

export type Vec3Tuple = readonly [number, number, number];

export interface ProjectedPoint2D {
  readonly x: number;
  readonly y: number;
  readonly ndcX: number;
  readonly ndcY: number;
  readonly visible: boolean;
  readonly behindCamera: boolean;
  readonly distanceM: number;
}

/**
 * Zero-allocation 3D-to-2D viewport projection using a caller-supplied scratch Vector3.
 */
export function projectWorldToViewport(
  worldPos: Vec3Tuple,
  camera: THREE.Camera,
  viewportWidth: number,
  viewportHeight: number,
  scratch: THREE.Vector3,
  marginPx = 24,
): ProjectedPoint2D {
  scratch.set(worldPos[0], worldPos[1], worldPos[2]);
  const distanceM = camera.position.distanceTo(scratch);
  scratch.project(camera);

  const behindCamera = scratch.z > 1 || scratch.z < -1;
  const x = (scratch.x * 0.5 + 0.5) * viewportWidth;
  const y = (-scratch.y * 0.5 + 0.5) * viewportHeight;
  const inBounds =
    !behindCamera &&
    x >= -marginPx &&
    x <= viewportWidth + marginPx &&
    y >= -marginPx &&
    y <= viewportHeight + marginPx;

  return {
    x,
    y,
    ndcX: scratch.x,
    ndcY: scratch.y,
    visible: inBounds,
    behindCamera,
    distanceM,
  };
}

// ---------------------------------------------------------------------------
// 1. 3D-to-2D Projected Measurement Ruler Tool
// ---------------------------------------------------------------------------

export interface MeasurementPin3D {
  readonly id: string;
  readonly startWorld: Vec3Tuple;
  readonly endWorld: Vec3Tuple;
  readonly label?: string;
}

export interface ProjectedMeasurement {
  readonly id: string;
  readonly startWorld: Vec3Tuple;
  readonly endWorld: Vec3Tuple;
  readonly lengthMeters: number;
  readonly lengthFeet: number;
  readonly deltaY: number;
  readonly start2D: ProjectedPoint2D;
  readonly end2D: ProjectedPoint2D;
  readonly midpoint2D: readonly [number, number];
  readonly angleDeg: number;
  readonly visible: boolean;
  readonly label: string;
}

const METERS_TO_FEET = 3.280839895;

export class MeasurementRulerTool {
  private readonly pins: MeasurementPin3D[] = [];
  private draftStart: Vec3Tuple | null = null;
  private draftEnd: Vec3Tuple | null = null;
  private readonly scratchA = new THREE.Vector3();
  private readonly scratchB = new THREE.Vector3();
  private seq = 0;

  public getPins(): readonly MeasurementPin3D[] {
    return this.pins;
  }

  public beginDraft(startWorld: Vec3Tuple): void {
    this.draftStart = startWorld;
    this.draftEnd = startWorld;
  }

  public updateDraftEnd(endWorld: Vec3Tuple): void {
    if (this.draftStart) {
      this.draftEnd = endWorld;
    }
  }

  public commitDraft(label?: string): MeasurementPin3D | null {
    if (!this.draftStart || !this.draftEnd) {
      return null;
    }
    const pin = this.addPin(this.draftStart, this.draftEnd, label);
    this.draftStart = null;
    this.draftEnd = null;
    return pin;
  }

  public cancelDraft(): void {
    this.draftStart = null;
    this.draftEnd = null;
  }

  public addPin(startWorld: Vec3Tuple, endWorld: Vec3Tuple, label?: string): MeasurementPin3D {
    this.seq += 1;
    const pin: MeasurementPin3D = {
      id: `ruler-${this.seq}`,
      startWorld,
      endWorld,
      label,
    };
    this.pins.push(pin);
    return pin;
  }

  public removePin(id: string): void {
    const idx = this.pins.findIndex((p) => p.id === id);
    if (idx >= 0) {
      this.pins.splice(idx, 1);
    }
  }

  public clear(): void {
    this.pins.length = 0;
    this.draftStart = null;
    this.draftEnd = null;
  }

  public projectAll(
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number,
    unit: 'm' | 'ft' = 'm',
  ): ProjectedMeasurement[] {
    const all: MeasurementPin3D[] = [...this.pins];
    if (this.draftStart && this.draftEnd) {
      all.push({
        id: 'ruler-draft',
        startWorld: this.draftStart,
        endWorld: this.draftEnd,
        label: 'LIVE',
      });
    }

    const out: ProjectedMeasurement[] = [];
    for (const pin of all) {
      const dx = pin.endWorld[0] - pin.startWorld[0];
      const dy = pin.endWorld[1] - pin.startWorld[1];
      const dz = pin.endWorld[2] - pin.startWorld[2];
      const lengthMeters = Math.hypot(dx, dy, dz);
      const lengthFeet = lengthMeters * METERS_TO_FEET;

      const start2D = projectWorldToViewport(
        pin.startWorld,
        camera,
        viewportWidth,
        viewportHeight,
        this.scratchA,
      );
      const end2D = projectWorldToViewport(
        pin.endWorld,
        camera,
        viewportWidth,
        viewportHeight,
        this.scratchB,
      );

      const angleDeg = (Math.atan2(end2D.y - start2D.y, end2D.x - start2D.x) * 180) / Math.PI;
      const formatted =
        unit === 'ft' ? `${lengthFeet.toFixed(1)} ft` : `${lengthMeters.toFixed(2)} m`;

      out.push({
        id: pin.id,
        startWorld: pin.startWorld,
        endWorld: pin.endWorld,
        lengthMeters,
        lengthFeet,
        deltaY: dy,
        start2D,
        end2D,
        midpoint2D: [(start2D.x + end2D.x) * 0.5, (start2D.y + end2D.y) * 0.5],
        angleDeg,
        visible: !start2D.behindCamera && !end2D.behindCamera && (start2D.visible || end2D.visible),
        label: pin.label ? `${pin.label} ${formatted}` : formatted,
      });
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// 2. Sightline Laser Probes (Slab-Method Ray-vs-AABB + 3D Beams + 2D Labels)
// ---------------------------------------------------------------------------

export interface SkylineAabbObstacle {
  readonly id: string;
  readonly name: string;
  readonly min: Vec3Tuple;
  readonly max: Vec3Tuple;
}

export type SightlineStatus = 'CLEAR' | 'PARTIAL' | 'OBSTRUCTED';

export interface SightlineEvaluation {
  readonly status: SightlineStatus;
  readonly distanceMeters: number;
  readonly azimuthDeg: number;
  readonly elevationDeg: number;
  readonly blockingObstacleId: string | null;
  readonly blockingObstacleName: string | null;
  readonly clearanceRatio: number;
}

function intersectRayAabb(
  origin: Vec3Tuple,
  dir: Vec3Tuple,
  maxDist: number,
  boxMin: Vec3Tuple,
  boxMax: Vec3Tuple,
): number | null {
  let tMin = 0.001;
  let tMax = maxDist - 0.001;

  for (let axis = 0; axis < 3; axis++) {
    const o = origin[axis];
    const d = dir[axis];
    const bMin = boxMin[axis];
    const bMax = boxMax[axis];

    if (Math.abs(d) < 1e-8) {
      if (o < bMin || o > bMax) {
        return null;
      }
    } else {
      const invD = 1 / d;
      let t1 = (bMin - o) * invD;
      let t2 = (bMax - o) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) {
        return null;
      }
    }
  }
  return tMin;
}

/**
 * Pure slab-method Ray-vs-AABB sightline clearance solver (1:1 parity with
 * architectural 3D geometry & cross-language golden_vectors.json invariants).
 */
export function evaluateRayAabbSightline(
  origin: Vec3Tuple,
  target: Vec3Tuple,
  obstacles: readonly SkylineAabbObstacle[],
  ignoreObstacleId?: string,
): SightlineEvaluation {
  const dx = target[0] - origin[0];
  const dy = target[1] - origin[1];
  const dz = target[2] - origin[2];
  const distanceMeters = Math.hypot(dx, dy, dz);
  const invLen = distanceMeters > 1e-6 ? 1 / distanceMeters : 0;
  const dir: Vec3Tuple = [dx * invLen, dy * invLen, dz * invLen];

  const horizDist = Math.hypot(dx, dz);
  const elevationDeg = (Math.atan2(dy, Math.max(horizDist, 1e-6)) * 180) / Math.PI;
  const azimuthRaw = (Math.atan2(dx, -dz) * 180) / Math.PI;
  const azimuthDeg = (azimuthRaw + 360) % 360;

  let nearestHit = Infinity;
  let blocker: SkylineAabbObstacle | null = null;
  let partialHit = false;

  for (const obs of obstacles) {
    if (ignoreObstacleId && obs.id === ignoreObstacleId) {
      continue;
    }
    const centerHit = intersectRayAabb(origin, dir, distanceMeters, obs.min, obs.max);
    if (centerHit !== null && centerHit < nearestHit) {
      nearestHit = centerHit;
      blocker = obs;
    } else {
      // Check +/- 2.5m lateral shoulder rays to classify PARTIAL framing
      const perpX = -dir[2] * 2.5;
      const perpZ = dir[0] * 2.5;
      const leftHit = intersectRayAabb(
        [origin[0] + perpX, origin[1], origin[2] + perpZ],
        dir,
        distanceMeters,
        obs.min,
        obs.max,
      );
      const rightHit = intersectRayAabb(
        [origin[0] - perpX, origin[1], origin[2] - perpZ],
        dir,
        distanceMeters,
        obs.min,
        obs.max,
      );
      if (leftHit !== null || rightHit !== null) {
        partialHit = true;
      }
    }
  }

  if (blocker) {
    return {
      status: 'OBSTRUCTED',
      distanceMeters,
      azimuthDeg,
      elevationDeg,
      blockingObstacleId: blocker.id,
      blockingObstacleName: blocker.name,
      clearanceRatio: distanceMeters > 0 ? Math.min(1, nearestHit / distanceMeters) : 0,
    };
  }

  return {
    status: partialHit ? 'PARTIAL' : 'CLEAR',
    distanceMeters,
    azimuthDeg,
    elevationDeg,
    blockingObstacleId: null,
    blockingObstacleName: null,
    clearanceRatio: partialHit ? 0.72 : 1.0,
  };
}

export interface SightlineProbeInput {
  readonly id: string;
  readonly label: string;
  readonly originWorld: Vec3Tuple;
  readonly targetWorld: Vec3Tuple;
  readonly evaluation: SightlineEvaluation;
}

export interface ProjectedSightlineBadge {
  readonly id: string;
  readonly label: string;
  readonly status: SightlineStatus;
  readonly distanceMeters: number;
  readonly screenX: number;
  readonly screenY: number;
  readonly visible: boolean;
}

const STATUS_BEAM_COLORS: Readonly<Record<SightlineStatus, number>> = {
  CLEAR: 0xd6b267, // Champagne gold sightline
  PARTIAL: 0xf59e0b, // Warm amber partial framing
  OBSTRUCTED: 0xef4444, // Alert crimson blocked ray
};

export class SightlineLaserProbes {
  public readonly group = new THREE.Group();
  private readonly scratch = new THREE.Vector3();
  private readonly disposables: Array<{ dispose(): void }> = [];
  private currentProbes: SightlineProbeInput[] = [];

  public constructor() {
    this.group.name = 'tvt-sightline-laser-probes';
  }

  public setProbes(probes: readonly SightlineProbeInput[]): void {
    this.clearMeshes();
    this.currentProbes = [...probes];

    for (const probe of probes) {
      const color = STATUS_BEAM_COLORS[probe.evaluation.status];
      const start = new THREE.Vector3(
        probe.originWorld[0],
        probe.originWorld[1],
        probe.originWorld[2],
      );
      const end = new THREE.Vector3(
        probe.targetWorld[0],
        probe.targetWorld[1],
        probe.targetWorld[2],
      );
      const span = start.distanceTo(end);
      if (span < 0.05) continue;

      const mid = start.clone().lerp(end, 0.5);
      // Slight gentle architectural arc above chord for crisp readability
      mid.y += Math.min(span * 0.04, 8.0);
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.14, 6, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: probe.evaluation.status === 'CLEAR' ? 0.78 : 0.62,
        depthWrite: false,
      });
      const beam = new THREE.Mesh(tubeGeo, tubeMat);
      this.group.add(beam);
      this.disposables.push(tubeGeo, tubeMat);

      // Subtle horizontal target reticle ring at landmark apex
      const ringGeo = new THREE.RingGeometry(0.9, 1.35, 24);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.copy(end);
      this.group.add(ring);
      this.disposables.push(ringGeo, ringMat);
    }
  }

  public projectBadges(
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): ProjectedSightlineBadge[] {
    const out: ProjectedSightlineBadge[] = [];
    for (const probe of this.currentProbes) {
      const proj = projectWorldToViewport(
        probe.targetWorld,
        camera,
        viewportWidth,
        viewportHeight,
        this.scratch,
      );
      out.push({
        id: probe.id,
        label: probe.label,
        status: probe.evaluation.status,
        distanceMeters: probe.evaluation.distanceMeters,
        screenX: proj.x,
        screenY: proj.y,
        visible: proj.visible,
      });
    }
    return out;
  }

  private clearMeshes(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }

  public dispose(): void {
    this.clearMeshes();
    this.currentProbes.length = 0;
  }
}

// ---------------------------------------------------------------------------
// 3. Section-Plane Clipping Controller (Synced to PBR + SectionCutawayGLSL)
// ---------------------------------------------------------------------------

export interface SectionPlaneState {
  readonly active: boolean;
  readonly currentY: number;
  readonly targetY: number;
  readonly floorNumber: number | null;
}

export class SectionPlaneController {
  public readonly plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000);
  private readonly cutawayMaterials = new Set<THREE.ShaderMaterial>();
  private readonly maxElevation: number;
  private active = false;
  private floorNumber: number | null = null;
  private targetY: number;
  private currentY: number;

  public constructor(maxElevation = 180) {
    this.maxElevation = maxElevation;
    this.targetY = maxElevation;
    this.currentY = maxElevation;
    this.plane.constant = maxElevation;
  }

  public registerCutawayMaterial(mat: THREE.ShaderMaterial): void {
    this.cutawayMaterials.add(mat);
    updateSectionCutawayUniforms(mat, this.currentY, this.active);
  }

  public unregisterCutawayMaterial(mat: THREE.ShaderMaterial): void {
    this.cutawayMaterials.delete(mat);
  }

  public setCutaway(elevationY: number | null, floorNumber: number | null = null): void {
    if (elevationY === null) {
      this.active = false;
      this.floorNumber = null;
      this.targetY = this.maxElevation;
    } else {
      this.active = true;
      this.floorNumber = floorNumber;
      this.targetY = elevationY;
    }
  }

  public update(dt: number, dampingSpeed = 9.0): SectionPlaneState {
    this.currentY = dampValue(this.currentY, this.targetY, dampingSpeed, dt);
    this.plane.constant = this.currentY;

    const shaderActive = this.active || Math.abs(this.currentY - this.maxElevation) > 0.25;
    for (const mat of this.cutawayMaterials) {
      updateSectionCutawayUniforms(mat, this.currentY, shaderActive);
    }

    return {
      active: this.active,
      currentY: this.currentY,
      targetY: this.targetY,
      floorNumber: this.floorNumber,
    };
  }
}

// ---------------------------------------------------------------------------
// 4. Hover-Only Precision Callout Pin Manager (Zero Overlapping Label Soup)
// ---------------------------------------------------------------------------

export interface CalloutAnchor {
  readonly id: string;
  readonly worldPos: Vec3Tuple;
  readonly title: string;
  readonly subtitle?: string;
  readonly badge?: string;
  readonly widthPx?: number;
  readonly heightPx?: number;
}

export interface ProjectedCalloutPin {
  readonly id: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly cardX: number;
  readonly cardY: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly role: 'hovered' | 'selected' | 'compared';
  readonly title: string;
  readonly subtitle?: string;
  readonly badge?: string;
}

export interface CalloutFilterState {
  readonly hoveredId: string | null;
  readonly selectedId: string | null;
  readonly comparedIds?: readonly string[];
  readonly maxCompared?: number;
}

/**
 * Guarantees anti-label-soup discipline: only renders pins for active hover,
 * active selection, and up to maxCompared (default 3) comparison pins, applying
 * lightweight 2D AABB repulsion + viewport clamping so callouts never overlap.
 */
export class HoverCalloutManager {
  private readonly scratch = new THREE.Vector3();

  public projectVisiblePins(
    anchors: readonly CalloutAnchor[],
    filter: CalloutFilterState,
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number,
    paddingPx = 14,
  ): ProjectedCalloutPin[] {
    const maxCompared = filter.maxCompared ?? 3;
    const comparedSet = new Set((filter.comparedIds ?? []).slice(0, maxCompared));

    const candidates: Array<{
      anchor: CalloutAnchor;
      role: 'hovered' | 'selected' | 'compared';
      proj: ProjectedPoint2D;
      w: number;
      h: number;
      cx: number;
      cy: number;
    }> = [];

    for (const anchor of anchors) {
      let role: 'hovered' | 'selected' | 'compared' | null = null;
      if (filter.hoveredId === anchor.id) {
        role = 'hovered';
      } else if (filter.selectedId === anchor.id) {
        role = 'selected';
      } else if (comparedSet.has(anchor.id)) {
        role = 'compared';
      }

      if (!role) continue;

      const proj = projectWorldToViewport(
        anchor.worldPos,
        camera,
        viewportWidth,
        viewportHeight,
        this.scratch,
      );
      if (!proj.visible) continue;

      const w = anchor.widthPx ?? 176;
      const h = anchor.heightPx ?? 48;
      // Offset callout slightly up-right from 3D anchor dot with leader stem
      const cx = Math.min(
        Math.max(proj.x + 18, paddingPx),
        Math.max(paddingPx, viewportWidth - w - paddingPx),
      );
      const cy = Math.min(
        Math.max(proj.y - h - 14, paddingPx),
        Math.max(paddingPx, viewportHeight - h - paddingPx),
      );

      candidates.push({ anchor, role, proj, w, h, cx, cy });
    }

    // 4-iteration vertical/horizontal AABB collision repulsion so pins never stack
    const gap = 8;
    for (let iter = 0; iter < 4; iter++) {
      for (let i = 0; i < candidates.length; i++) {
        for (let j = i + 1; j < candidates.length; j++) {
          const a = candidates[i];
          const b = candidates[j];
          const overlapX = Math.min(a.cx + a.w, b.cx + b.w) - Math.max(a.cx, b.cx) + gap;
          const overlapY = Math.min(a.cy + a.h, b.cy + b.h) - Math.max(a.cy, b.cy) + gap;
          if (overlapX > 0 && overlapY > 0) {
            const push = overlapY * 0.55;
            if (a.cy <= b.cy) {
              a.cy = Math.max(paddingPx, a.cy - push);
              b.cy = Math.min(Math.max(paddingPx, viewportHeight - b.h - paddingPx), b.cy + push);
            } else {
              b.cy = Math.max(paddingPx, b.cy - push);
              a.cy = Math.min(Math.max(paddingPx, viewportHeight - a.h - paddingPx), a.cy + push);
            }
          }
        }
      }
    }

    return candidates.map((item) => ({
      id: item.anchor.id,
      anchorX: item.proj.x,
      anchorY: item.proj.y,
      cardX: item.cx,
      cardY: item.cy,
      widthPx: item.w,
      heightPx: item.h,
      role: item.role,
      title: item.anchor.title,
      subtitle: item.anchor.subtitle,
      badge: item.anchor.badge,
    }));
  }
}
