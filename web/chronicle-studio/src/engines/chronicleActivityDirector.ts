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
  engineerAlertness: number;
  engineerConsoleReach: number;
  engineerCelebrate: number;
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
      'Golden event packets flow steadily into immutable SHA-256 ledger rings as SRE monitors throughput.',
    statusVi:
      'Gói sự kiện vàng chảy đều vào vòng sổ cái SHA-256 bất biến dưới giám sát của kỹ sư SRE.',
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
      engineerAlertness: 0.25,
      engineerConsoleReach: 0.48,
      engineerCelebrate: 0.0,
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
      'Faulted worker pod flashes crimson alert ring; SRE engages instant deterministic recovery console.',
    statusVi:
      'Pod worker gặp sự cố nhấp nháy vòng cảnh báo đỏ; kỹ sư kích hoạt bảng khôi phục tức thì.',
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
      engineerAlertness: 1.0,
      engineerConsoleReach: 1.0,
      engineerCelebrate: 0.0,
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
      'Blazing cyan-gold replay wave sweeps checkpoint rings restoring exact state with 0 duplicate calls.',
    statusVi:
      'Sóng tái chạy lam-vàng quét qua vòng snapshot phục hồi chính xác trạng thái với 0 lệnh trùng.',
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
      engineerAlertness: 0.62,
      engineerConsoleReach: 0.86,
      engineerCelebrate: 0.28,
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
      'Emerald verification crown glows above vault and console as SRE logs 100% deterministic durability.',
    statusVi:
      'Vương miện xác thực lục bảo tỏa sáng trên hầm và bảng điều khiển, xác nhận toàn vẹn 100%.',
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
      engineerAlertness: 0.18,
      engineerConsoleReach: 0.34,
      engineerCelebrate: 1.0,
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
    engineerAlertness: src.engineerAlertness,
    engineerConsoleReach: src.engineerConsoleReach,
    engineerCelebrate: src.engineerCelebrate,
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
  current.engineerAlertness += (target.engineerAlertness - current.engineerAlertness) * alpha;
  current.engineerConsoleReach +=
    (target.engineerConsoleReach - current.engineerConsoleReach) * alpha;
  current.engineerCelebrate += (target.engineerCelebrate - current.engineerCelebrate) * alpha;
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
