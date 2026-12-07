import type { ChronicleActivityPhaseId } from './chronicleActivityDirector';

export type ChronicleTourStopId =
  | 'architect_console'
  | 'wal_spine_vault'
  | 'replay_core'
  | 'vault_overview';

export interface ChronicleCameraPose {
  yaw: number;
  pitch: number;
  dist: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

export interface ChronicleTourStopSpec {
  readonly id: ChronicleTourStopId;
  readonly index: number;
  readonly code: string;
  readonly labelEn: string;
  readonly labelVi: string;
  readonly shortEn: string;
  readonly shortVi: string;
  readonly captionEn: string;
  readonly captionVi: string;
  readonly linkedPhase: ChronicleActivityPhaseId;
  readonly transitionSec: number;
  readonly dwellSec: number;
  readonly pose: Readonly<ChronicleCameraPose>;
}

export interface ChronicleGuidedTourSnapshot {
  readonly active: boolean;
  readonly stopIndex: number;
  readonly stopSpec: ChronicleTourStopSpec;
  readonly totalStops: number;
  readonly stage: 'idle' | 'gliding' | 'dwelling';
  readonly segmentProgress: number;
}

export const CHRONICLE_TOUR_STOPS: readonly ChronicleTourStopSpec[] = [
  {
    id: 'architect_console',
    index: 0,
    code: '01',
    labelEn: '01 Architect & Replay Console',
    labelVi: '01 Kiến Trúc Sư & Bảng Replay',
    shortEn: '01 Console',
    shortVi: '01 Bảng SRE',
    captionEn: 'Principal SRE monitors append-only event packets & live snapshot console.',
    captionVi: 'Kỹ sư SRE giám sát gói sự kiện bất biến và bảng điều khiển snapshot trực tiếp.',
    linkedPhase: 'log_append',
    transitionSec: 1.55,
    dwellSec: 3.8,
    pose: {
      yaw: 0.22,
      pitch: 0.3,
      dist: 8.0,
      targetX: -2.78,
      targetY: 0.92,
      targetZ: 3.18,
    },
  },
  {
    id: 'wal_spine_vault',
    index: 1,
    code: '02',
    labelEn: '02 WAL Spine & Checkpoint Vault',
    labelVi: '02 Trục WAL & Hầm Snapshot',
    shortEn: '02 WAL Vault',
    shortVi: '02 Hầm WAL',
    captionEn: 'SHA-256 hash-chained sub-floor tape, crash worker pod & PG17 Outbox platters.',
    captionVi: 'Băng sự kiện băm SHA-256 dưới sàn kính, pod khôi phục và đĩa Outbox PG17.',
    linkedPhase: 'worker_crash',
    transitionSec: 1.85,
    dwellSec: 3.8,
    pose: {
      yaw: 0.4,
      pitch: 0.31,
      dist: 9.9,
      targetX: 1.65,
      targetY: 0.96,
      targetZ: 1.55,
    },
  },
  {
    id: 'replay_core',
    index: 2,
    code: '03',
    labelEn: '03 Crash Recovery & Replay Core',
    labelVi: '03 Lõi Khôi Phục & Tái Chạy',
    shortEn: '03 Replay Core',
    shortVi: '03 Lõi Replay',
    captionEn: 'Deterministic cyan-gold replay wave sweeps Step 3 DebitLedger with 0 duplicates.',
    captionVi: 'Sóng tái chạy lam-vàng quét qua Bước 3 DebitLedger đảm bảo 0 trùng lặp.',
    linkedPhase: 'event_replay',
    transitionSec: 1.85,
    dwellSec: 3.8,
    pose: {
      yaw: -0.25,
      pitch: 0.35,
      dist: 9.4,
      targetX: -1.15,
      targetY: 1.38,
      targetZ: 0.35,
    },
  },
  {
    id: 'vault_overview',
    index: 3,
    code: '04',
    labelEn: '04 Full Chronicle Vault Overview',
    labelVi: '04 Toàn Cảnh Hầm Chronicle',
    shortEn: '04 Vault Hall',
    shortVi: '04 Toàn Cảnh',
    captionEn: 'Complete 6-stage Saga bridge, Epoch 409 Fence Portal & 64-slot Timer Wheel.',
    captionVi: 'Toàn cảnh cầu Saga 6 bước, cổng rào Epoch 409 và bánh xe Timer 64 khe.',
    linkedPhase: 'zero_loss_ok',
    transitionSec: 1.9,
    dwellSec: 4.0,
    pose: {
      yaw: 0.04,
      pitch: 0.34,
      dist: 17.8,
      targetX: 0.05,
      targetY: 1.32,
      targetZ: -0.2,
    },
  },
] as const;

/**
 * C2-continuous quintic smoothstep (6t^5 - 15t^4 + 10t^3):
 * Both velocity (f') and acceleration (f'') are zero at t=0 and t=1 for cinema-grade glides.
 */
export function smootherstepC2(t: number): number {
  const x = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Computes the shortest signed angular delta from `fromRad` to `toRad` in [-PI, +PI].
 */
export function shortestAngleDelta(fromRad: number, toRad: number): number {
  let delta = (toRad - fromRad) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

/**
 * Writes C2-interpolated spherical + target camera coordinates directly into `out` (zero allocation).
 */
export function interpolateCameraPoseC2(
  from: Readonly<ChronicleCameraPose>,
  to: Readonly<ChronicleCameraPose>,
  rawT: number,
  out: ChronicleCameraPose,
): ChronicleCameraPose {
  const u = smootherstepC2(rawT);
  const dYaw = shortestAngleDelta(from.yaw, to.yaw);
  out.yaw = from.yaw + dYaw * u;
  out.pitch = from.pitch + (to.pitch - from.pitch) * u;
  out.dist = from.dist + (to.dist - from.dist) * u;
  out.targetX = from.targetX + (to.targetX - from.targetX) * u;
  out.targetY = from.targetY + (to.targetY - from.targetY) * u;
  out.targetZ = from.targetZ + (to.targetZ - from.targetZ) * u;
  return out;
}

export class ChronicleGuidedTour {
  private active = false;
  private stopIndex = 0;
  private stage: 'idle' | 'gliding' | 'dwelling' = 'idle';
  private segmentElapsedSec = 0;

  // Pre-allocated mutable poses (zero per-frame allocations)
  private readonly fromPose: ChronicleCameraPose = { ...CHRONICLE_TOUR_STOPS[3].pose };
  private readonly currentPose: ChronicleCameraPose = { ...CHRONICLE_TOUR_STOPS[3].pose };

  public isActive(): boolean {
    return this.active;
  }

  public getStopIndex(): number {
    return this.stopIndex;
  }

  public getStopSpec(): ChronicleTourStopSpec {
    return CHRONICLE_TOUR_STOPS[this.stopIndex];
  }

  public getPose(): Readonly<ChronicleCameraPose> {
    return this.currentPose;
  }

  public getSnapshot(): ChronicleGuidedTourSnapshot {
    const spec = CHRONICLE_TOUR_STOPS[this.stopIndex];
    const denom = this.stage === 'gliding' ? spec.transitionSec : spec.dwellSec;
    const progress =
      !this.active || denom <= 0
        ? 0
        : Math.max(0, Math.min(1, this.segmentElapsedSec / denom));
    return {
      active: this.active,
      stopIndex: this.stopIndex,
      stopSpec: spec,
      totalStops: CHRONICLE_TOUR_STOPS.length,
      stage: this.stage,
      segmentProgress: progress,
    };
  }

  public start(
    startFromPose: Readonly<ChronicleCameraPose>,
    initialStopIndex = 0,
  ): ChronicleGuidedTourSnapshot {
    const clampedIdx =
      ((initialStopIndex % CHRONICLE_TOUR_STOPS.length) + CHRONICLE_TOUR_STOPS.length) %
      CHRONICLE_TOUR_STOPS.length;
    this.copyPose(startFromPose, this.fromPose);
    this.copyPose(startFromPose, this.currentPose);
    this.stopIndex = clampedIdx;
    this.active = true;
    this.stage = 'gliding';
    this.segmentElapsedSec = 0;
    return this.getSnapshot();
  }

  public jumpToStop(
    stopIndex: number,
    currentCameraPose: Readonly<ChronicleCameraPose>,
  ): ChronicleGuidedTourSnapshot {
    return this.start(currentCameraPose, stopIndex);
  }

  public nextStop(currentCameraPose: Readonly<ChronicleCameraPose>): ChronicleGuidedTourSnapshot {
    return this.start(currentCameraPose, (this.stopIndex + 1) % CHRONICLE_TOUR_STOPS.length);
  }

  public stop(): ChronicleGuidedTourSnapshot {
    this.active = false;
    this.stage = 'idle';
    this.segmentElapsedSec = 0;
    return this.getSnapshot();
  }

  /**
   * Advances tour clock (default strict dt clamp <= 0.05s).
   * Returns `{ pose, stopChanged }` where `stopChanged` is true when transitioning to a new stop.
   */
  public advance(
    rawDtSec: number,
    maxStepSec = 0.05,
  ): {
    readonly active: boolean;
    readonly stopChanged: boolean;
    readonly pose: Readonly<ChronicleCameraPose>;
  } {
    if (!this.active) {
      return { active: false, stopChanged: false, pose: this.currentPose };
    }
    const clampCap = Math.max(0.01, Math.min(0.25, maxStepSec));
    const dt = Math.min(clampCap, Math.max(0, Number.isFinite(rawDtSec) ? rawDtSec : 0));
    if (dt <= 0) {
      return { active: true, stopChanged: false, pose: this.currentPose };
    }

    let stopChanged = false;
    const spec = CHRONICLE_TOUR_STOPS[this.stopIndex];
    this.segmentElapsedSec += dt;

    if (this.stage === 'gliding') {
      const t = spec.transitionSec > 0 ? this.segmentElapsedSec / spec.transitionSec : 1;
      interpolateCameraPoseC2(this.fromPose, spec.pose, t, this.currentPose);
      if (this.segmentElapsedSec >= spec.transitionSec) {
        this.copyPose(spec.pose, this.currentPose);
        this.stage = 'dwelling';
        this.segmentElapsedSec = 0;
      }
    } else if (this.stage === 'dwelling') {
      // Subtle sinusoidal breathing parallax during dwell so frame feels alive without drifting
      const dwellProgress = spec.dwellSec > 0 ? this.segmentElapsedSec / spec.dwellSec : 1;
      const sway = Math.sin(dwellProgress * Math.PI * 2) * 0.022;
      this.currentPose.yaw = spec.pose.yaw + sway;
      this.currentPose.pitch = spec.pose.pitch + Math.sin(dwellProgress * Math.PI) * 0.008;
      this.currentPose.dist = spec.pose.dist;
      this.currentPose.targetX = spec.pose.targetX;
      this.currentPose.targetY = spec.pose.targetY;
      this.currentPose.targetZ = spec.pose.targetZ;

      if (this.segmentElapsedSec >= spec.dwellSec) {
        this.copyPose(this.currentPose, this.fromPose);
        this.stopIndex = (this.stopIndex + 1) % CHRONICLE_TOUR_STOPS.length;
        this.stage = 'gliding';
        this.segmentElapsedSec = 0;
        stopChanged = true;
      }
    }

    return { active: true, stopChanged, pose: this.currentPose };
  }

  private copyPose(src: Readonly<ChronicleCameraPose>, dst: ChronicleCameraPose): void {
    dst.yaw = src.yaw;
    dst.pitch = src.pitch;
    dst.dist = src.dist;
    dst.targetX = src.targetX;
    dst.targetY = src.targetY;
    dst.targetZ = src.targetZ;
  }
}
