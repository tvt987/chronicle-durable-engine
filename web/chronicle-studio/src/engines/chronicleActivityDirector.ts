export type ChronicleActivityPhaseId =
  | 'log_append'
  | 'worker_crash'
  | 'event_replay'
  | 'zero_loss_ok';

export interface ChronicleDirectorPose {
  packetSpeed: number;
  replayWaveActive: number;
  replayWaveSpeed: number;
  podFaulted: number;
  podRestored: number;
  podTilt: number;
  podAlertPulse: number;
  guardBeamIntensity: number;
  vaultSealIntensity: number;
  verificationCrownScale: number;
  stylusSweepSpeed: number;
  stylusRewindArc: number;
  chronometerGearRpm: number;
  pneumaticRailDir: number;
  craneEngageDepth: number;
}

export interface ChronicleActivityPhaseSpec {
  readonly id: ChronicleActivityPhaseId;
  readonly index: number;
  readonly labelEn: string;
  readonly labelVi: string;
  readonly badgeEn: string;
  readonly badgeVi: string;
  readonly statusEn: string;
  readonly statusVi: string;
  readonly durationSec: number;
  readonly accentHex: string;
  readonly primaryColorHex: number;
  readonly secondaryColorHex: number;
  readonly targetPose: Readonly<ChronicleDirectorPose>;
}

export interface ChronicleDirectorSnapshot {
  readonly phaseId: ChronicleActivityPhaseId;
  readonly phaseIndex: number;
  readonly phaseSpec: ChronicleActivityPhaseSpec;
  readonly autoCycle: boolean;
  readonly phaseElapsedSec: number;
  readonly phaseProgress: number;
  readonly cycleCount: number;
  readonly pose: Readonly<ChronicleDirectorPose>;
}

export const CHRONICLE_ACTIVITY_PHASES: readonly ChronicleActivityPhaseSpec[] = [
  {
    id: 'log_append',
    index: 0,
    labelEn: 'Log Append',
    labelVi: 'Ghi Nhật Ký Bền Vững',
    badgeEn: 'APPEND-ONLY',
    badgeVi: 'CHỈ GHI',
    statusEn:
      'Brass WAL-recorder stylus engraves SHA-256 drums while pneumatic capsules glide across all 6 stages.',
    statusVi:
      'Tay khắc đồng thau WAL ghi dấu trống SHA-256 khi khoang sự kiện khí nén trượt dọc 6 buồng.',
    durationSec: 6.5,
    accentHex: '#d8b268',
    primaryColorHex: 0xd8b268,
    secondaryColorHex: 0x38bdf8,
    targetPose: {
      packetSpeed: 1.0,
      replayWaveActive: 0.15,
      replayWaveSpeed: 0.55,
      podFaulted: 0.0,
      podRestored: 0.25,
      podTilt: 0.0,
      podAlertPulse: 0.0,
      guardBeamIntensity: 0.72,
      vaultSealIntensity: 0.52,
      verificationCrownScale: 0.18,
      stylusSweepSpeed: 1.0,
      stylusRewindArc: 0.12,
      chronometerGearRpm: 1.0,
      pneumaticRailDir: 1.0,
      craneEngageDepth: 0.36,
    },
  },
  {
    id: 'worker_crash',
    index: 1,
    labelEn: 'Worker Crash',
    labelVi: 'Mô Phỏng Sập Node',
    badgeEn: 'SIGKILL ALERT',
    badgeVi: 'CẢNH BÁO SẬP',
    statusEn:
      'SIGKILL @ Step 3: WAL stylus reverses into amber rewind arc; failover relay crane clamps DebitLedger.',
    statusVi:
      'SIGKILL Bước 3: Tay khắc WAL bật cung tua hổ phách; cần cẩu dự phòng khóa chặt buồng DebitLedger.',
    durationSec: 6.0,
    accentHex: '#ef4444',
    primaryColorHex: 0xef4444,
    secondaryColorHex: 0xf59e0b,
    targetPose: {
      packetSpeed: 0.22,
      replayWaveActive: 0.08,
      replayWaveSpeed: 0.2,
      podFaulted: 1.0,
      podRestored: 0.0,
      podTilt: 0.3,
      podAlertPulse: 1.0,
      guardBeamIntensity: 0.42,
      vaultSealIntensity: 0.28,
      verificationCrownScale: 0.0,
      stylusSweepSpeed: -1.35,
      stylusRewindArc: 1.0,
      chronometerGearRpm: -1.45,
      pneumaticRailDir: -0.45,
      craneEngageDepth: 1.0,
    },
  },
  {
    id: 'event_replay',
    index: 2,
    labelEn: 'Event Replay',
    labelVi: 'Tái Chạy Từ Snapshot',
    badgeEn: '0 DUP REPLAY',
    badgeVi: '0 TRÙNG LẶP',
    statusEn:
      'Chronometer gears rewind & replay Step 3 in cyan-gold while pneumatic capsules verify 0 duplicate calls.',
    statusVi:
      'Bánh răng đồng hồ tua và tái chạy Bước 3 màu lam-vàng, khoang khí nén xác thực 0 lệnh trùng.',
    durationSec: 6.5,
    accentHex: '#22d3ee',
    primaryColorHex: 0x22d3ee,
    secondaryColorHex: 0xfbbf24,
    targetPose: {
      packetSpeed: 2.2,
      replayWaveActive: 1.0,
      replayWaveSpeed: 1.9,
      podFaulted: 0.0,
      podRestored: 0.85,
      podTilt: 0.04,
      podAlertPulse: 0.15,
      guardBeamIntensity: 1.32,
      vaultSealIntensity: 1.05,
      verificationCrownScale: 0.62,
      stylusSweepSpeed: -1.85,
      stylusRewindArc: 0.88,
      chronometerGearRpm: -2.2,
      pneumaticRailDir: 1.45,
      craneEngageDepth: 0.84,
    },
  },
  {
    id: 'zero_loss_ok',
    index: 3,
    labelEn: 'Zero-Loss OK',
    labelVi: 'Khôi Phục Toàn Vẹn',
    badgeEn: '100% DURABLE',
    badgeVi: 'BỀN VỮNG 100%',
    statusEn:
      'Emerald verification crowns & brass chronometer escapement lock 100% deterministic durability.',
    statusVi:
      'Vương miện lục bảo cùng bộ thoát đồng hồ đồng thau chốt toàn vẹn xác định 100% không mất mát.',
    durationSec: 6.0,
    accentHex: '#10b981',
    primaryColorHex: 0x10b981,
    secondaryColorHex: 0xd8b268,
    targetPose: {
      packetSpeed: 1.28,
      replayWaveActive: 0.3,
      replayWaveSpeed: 0.72,
      podFaulted: 0.0,
      podRestored: 1.0,
      podTilt: 0.0,
      podAlertPulse: 0.0,
      guardBeamIntensity: 1.4,
      vaultSealIntensity: 1.45,
      verificationCrownScale: 1.0,
      stylusSweepSpeed: 0.72,
      stylusRewindArc: 0.0,
      chronometerGearRpm: 0.85,
      pneumaticRailDir: 1.0,
      craneEngageDepth: 0.48,
    },
  },
] as const;

const PHASE_BY_ID: Record<ChronicleActivityPhaseId, ChronicleActivityPhaseSpec> = {
  log_append: CHRONICLE_ACTIVITY_PHASES[0],
  worker_crash: CHRONICLE_ACTIVITY_PHASES[1],
  event_replay: CHRONICLE_ACTIVITY_PHASES[2],
  zero_loss_ok: CHRONICLE_ACTIVITY_PHASES[3],
};

export function getChroniclePhaseSpec(phaseId: ChronicleActivityPhaseId): ChronicleActivityPhaseSpec {
  return PHASE_BY_ID[phaseId];
}

export function getNextChroniclePhaseId(phaseId: ChronicleActivityPhaseId): ChronicleActivityPhaseId {
  const idx = PHASE_BY_ID[phaseId].index;
  return CHRONICLE_ACTIVITY_PHASES[(idx + 1) % CHRONICLE_ACTIVITY_PHASES.length].id;
}

function clonePose(src: Readonly<ChronicleDirectorPose>): ChronicleDirectorPose {
  return {
    packetSpeed: src.packetSpeed,
    replayWaveActive: src.replayWaveActive,
    replayWaveSpeed: src.replayWaveSpeed,
    podFaulted: src.podFaulted,
    podRestored: src.podRestored,
    podTilt: src.podTilt,
    podAlertPulse: src.podAlertPulse,
    guardBeamIntensity: src.guardBeamIntensity,
    vaultSealIntensity: src.vaultSealIntensity,
    verificationCrownScale: src.verificationCrownScale,
    stylusSweepSpeed: src.stylusSweepSpeed,
    stylusRewindArc: src.stylusRewindArc,
    chronometerGearRpm: src.chronometerGearRpm,
    pneumaticRailDir: src.pneumaticRailDir,
    craneEngageDepth: src.craneEngageDepth,
  };
}

function dampPose(
  current: ChronicleDirectorPose,
  target: Readonly<ChronicleDirectorPose>,
  speed: number,
  dt: number,
): void {
  const alpha = 1 - Math.exp(-Math.max(0, speed) * Math.max(0, dt));
  current.packetSpeed += (target.packetSpeed - current.packetSpeed) * alpha;
  current.replayWaveActive += (target.replayWaveActive - current.replayWaveActive) * alpha;
  current.replayWaveSpeed += (target.replayWaveSpeed - current.replayWaveSpeed) * alpha;
  current.podFaulted += (target.podFaulted - current.podFaulted) * alpha;
  current.podRestored += (target.podRestored - current.podRestored) * alpha;
  current.podTilt += (target.podTilt - current.podTilt) * alpha;
  current.podAlertPulse += (target.podAlertPulse - current.podAlertPulse) * alpha;
  current.guardBeamIntensity += (target.guardBeamIntensity - current.guardBeamIntensity) * alpha;
  current.vaultSealIntensity += (target.vaultSealIntensity - current.vaultSealIntensity) * alpha;
  current.verificationCrownScale +=
    (target.verificationCrownScale - current.verificationCrownScale) * alpha;
  current.stylusSweepSpeed += (target.stylusSweepSpeed - current.stylusSweepSpeed) * alpha;
  current.stylusRewindArc += (target.stylusRewindArc - current.stylusRewindArc) * alpha;
  current.chronometerGearRpm += (target.chronometerGearRpm - current.chronometerGearRpm) * alpha;
  current.pneumaticRailDir += (target.pneumaticRailDir - current.pneumaticRailDir) * alpha;
  current.craneEngageDepth += (target.craneEngageDepth - current.craneEngageDepth) * alpha;
}

export class ChronicleActivityDirector {
  private phaseId: ChronicleActivityPhaseId;
  private autoCycle: boolean;
  private phaseElapsedSec = 0;
  private cycleCount = 0;
  private readonly pose: ChronicleDirectorPose;

  public constructor(
    initialPhase: ChronicleActivityPhaseId = 'log_append',
    autoCycle = true,
  ) {
    this.phaseId = initialPhase;
    this.autoCycle = autoCycle;
    this.pose = clonePose(getChroniclePhaseSpec(initialPhase).targetPose);
  }

  public getPhaseId(): ChronicleActivityPhaseId {
    return this.phaseId;
  }

  public isAutoCycle(): boolean {
    return this.autoCycle;
  }

  public getPose(): Readonly<ChronicleDirectorPose> {
    return this.pose;
  }

  public getSnapshot(): ChronicleDirectorSnapshot {
    const spec = getChroniclePhaseSpec(this.phaseId);
    const progress =
      spec.durationSec > 0 ? Math.min(1, Math.max(0, this.phaseElapsedSec / spec.durationSec)) : 0;
    return {
      phaseId: this.phaseId,
      phaseIndex: spec.index,
      phaseSpec: spec,
      autoCycle: this.autoCycle,
      phaseElapsedSec: this.phaseElapsedSec,
      phaseProgress: progress,
      cycleCount: this.cycleCount,
      pose: clonePose(this.pose),
    };
  }

  public setPhase(
    phaseId: ChronicleActivityPhaseId,
    options?: { pauseAutoCycle?: boolean; snapPose?: boolean },
  ): ChronicleDirectorSnapshot {
    this.phaseId = phaseId;
    this.phaseElapsedSec = 0;
    if (options?.pauseAutoCycle) {
      this.autoCycle = false;
    }
    if (options?.snapPose) {
      const target = getChroniclePhaseSpec(phaseId).targetPose;
      Object.assign(this.pose, target);
    }
    return this.getSnapshot();
  }

  public stepNext(options?: { pauseAutoCycle?: boolean }): ChronicleDirectorSnapshot {
    const nextId = getNextChroniclePhaseId(this.phaseId);
    if (nextId === 'log_append') {
      this.cycleCount += 1;
    }
    return this.setPhase(nextId, options);
  }

  public setAutoCycle(enabled: boolean): ChronicleDirectorSnapshot {
    this.autoCycle = enabled;
    return this.getSnapshot();
  }

  public toggleAutoCycle(): ChronicleDirectorSnapshot {
    this.autoCycle = !this.autoCycle;
    return this.getSnapshot();
  }

  public reset(): ChronicleDirectorSnapshot {
    this.phaseId = 'log_append';
    this.autoCycle = true;
    this.phaseElapsedSec = 0;
    this.cycleCount = 0;
    Object.assign(this.pose, getChroniclePhaseSpec('log_append').targetPose);
    return this.getSnapshot();
  }

  /**
   * Advances simulation clock with strict dt clamp (<= 0.05s) and returns true if phase transitioned.
   */
  public advance(rawDtSec: number): boolean {
    if (!Number.isFinite(rawDtSec) || rawDtSec <= 0) {
      return false;
    }
    const dt = Math.min(0.05, rawDtSec);
    let transitioned = false;

    this.phaseElapsedSec += dt;
    const spec = getChroniclePhaseSpec(this.phaseId);
    if (this.autoCycle && this.phaseElapsedSec >= spec.durationSec) {
      const nextId = getNextChroniclePhaseId(this.phaseId);
      if (nextId === 'log_append') {
        this.cycleCount += 1;
      }
      this.phaseId = nextId;
      this.phaseElapsedSec = 0;
      transitioned = true;
    }

    const activeSpec = getChroniclePhaseSpec(this.phaseId);
    dampPose(this.pose, activeSpec.targetPose, 7.5, dt);
    return transitioned;
  }
}
