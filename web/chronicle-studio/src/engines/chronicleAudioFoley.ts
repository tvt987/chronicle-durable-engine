import type { ChronicleActivityPhaseId } from './chronicleActivityDirector';

export type VaultFoleyCueKind =
  | 'wal_tick'
  | 'worker_crash'
  | 'replay_shimmer'
  | 'checkpoint_commit'
  | 'saga_compensation'
  | 'tour_waypoint';

export interface ChronicleAudioFoleyOptions {
  /** Optional factory override for deterministic testing or custom Web Audio routing. */
  readonly audioContextFactory?: () => AudioContext | null;
}

export interface ChronicleAudioFoleySnapshot {
  readonly enabled: boolean;
  readonly active: boolean;
  readonly contextCreated: boolean;
  readonly pausedByStage: boolean;
  readonly pausedByModal: boolean;
  readonly pausedByHidden: boolean;
  readonly disposed: boolean;
}

function createDefaultAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

/**
 * Opt-In Procedural Web Audio Durable Execution Vault Foley Engine.
 * - Strictly muted by default: creates ZERO AudioContext until user clicks Sound: ON.
 * - 100% procedural Web Audio API synthesis ($0, zero external audio assets, CSP-safe).
 * - Auto-silences immediately on tvt:pause-bg-webgl, document.hidden, stage pause, or dispose().
 */
export class ChronicleAudioFoley {
  private readonly audioContextFactory: () => AudioContext | null;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bedGain: GainNode | null = null;
  private bedOscA: OscillatorNode | null = null;
  private bedOscB: OscillatorNode | null = null;
  private bedFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private enabled = false;
  private pausedByStage = false;
  private pausedByModal = false;
  private pausedByHidden = false;
  private disposed = false;
  private listenersAttached = false;
  private tickAccumulatorSec = 0;

  public constructor(options?: ChronicleAudioFoleyOptions) {
    this.audioContextFactory = options?.audioContextFactory ?? createDefaultAudioContext;
  }

  public isEnabled(): boolean {
    return this.enabled && !this.disposed;
  }

  public isAudible(): boolean {
    return (
      this.enabled &&
      !this.disposed &&
      !this.pausedByStage &&
      !this.pausedByModal &&
      !this.pausedByHidden &&
      this.ctx !== null
    );
  }

  public hasAudioContext(): boolean {
    return this.ctx !== null;
  }

  public getSnapshot(): ChronicleAudioFoleySnapshot {
    return {
      enabled: this.enabled,
      active: this.isAudible(),
      contextCreated: this.ctx !== null,
      pausedByStage: this.pausedByStage,
      pausedByModal: this.pausedByModal,
      pausedByHidden: this.pausedByHidden,
      disposed: this.disposed,
    };
  }

  /**
   * User opt-in toggle. Only initializes AudioContext when transitioning to enabled = true.
   */
  public setEnabled(nextEnabled: boolean): boolean {
    if (this.disposed) return false;
    if (nextEnabled === this.enabled) return this.enabled;

    if (!nextEnabled) {
      this.enabled = false;
      this.syncOutputState();
      return false;
    }

    if (!this.ensureAudioGraph()) {
      this.enabled = false;
      return false;
    }

    this.enabled = true;
    this.attachLifecycleListeners();
    if (typeof document !== 'undefined') {
      this.pausedByHidden = document.hidden;
    }
    this.syncOutputState();
    this.playCue('wal_tick', 0.85);
    return true;
  }

  public toggle(): boolean {
    return this.setEnabled(!this.enabled);
  }

  public setStagePaused(paused: boolean): void {
    if (this.disposed) return;
    this.pausedByStage = paused;
    this.syncOutputState();
  }

  public setModalPaused(paused: boolean): void {
    if (this.disposed) return;
    this.pausedByModal = paused;
    this.syncOutputState();
  }

  public setDocumentHidden(hidden: boolean): void {
    if (this.disposed) return;
    this.pausedByHidden = hidden;
    this.syncOutputState();
  }

  /**
   * Advances subtle rhythmic mechanical WAL escapement ticks when audio is active.
   */
  public tick(rawDtSec: number, phaseId: ChronicleActivityPhaseId): void {
    if (!this.isAudible()) return;
    const dt = Math.min(0.05, Math.max(0, Number.isFinite(rawDtSec) ? rawDtSec : 0));
    if (dt <= 0) return;

    const intervalSec =
      phaseId === 'event_replay'
        ? 0.42
        : phaseId === 'worker_crash'
          ? 1.15
          : phaseId === 'zero_loss_ok'
            ? 1.05
            : 0.78;

    this.tickAccumulatorSec += dt;
    if (this.tickAccumulatorSec >= intervalSec) {
      this.tickAccumulatorSec %= intervalSec;
      this.playCue('wal_tick', phaseId === 'event_replay' ? 0.65 : 0.45);
    }
  }

  /**
   * Plays domain-authentic foley transition signature for each Chronicle Choreography phase.
   */
  public onPhaseTransition(phaseId: ChronicleActivityPhaseId): void {
    if (!this.isAudible()) return;
    this.tickAccumulatorSec = 0;
    if (phaseId === 'worker_crash') {
      this.playCue('worker_crash');
    } else if (phaseId === 'event_replay') {
      this.playCue('replay_shimmer');
    } else if (phaseId === 'zero_loss_ok') {
      this.playCue('checkpoint_commit');
    } else {
      this.playCue('wal_tick', 0.9);
    }
  }

  public playCue(kind: VaultFoleyCueKind, intensity = 1.0): void {
    if (!this.isAudible() || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const gainScale = Math.max(0.15, Math.min(1.2, intensity));

    if (kind === 'wal_tick') {
      this.synthEscapementTick(ctx, this.masterGain, now, gainScale);
      return;
    }
    if (kind === 'worker_crash') {
      this.synthCrashAlert(ctx, this.masterGain, now, gainScale);
      return;
    }
    if (kind === 'replay_shimmer') {
      this.synthReplayShimmer(ctx, this.masterGain, now, gainScale);
      return;
    }
    if (kind === 'checkpoint_commit') {
      this.synthCommitChime(ctx, this.masterGain, now, gainScale);
      return;
    }
    if (kind === 'saga_compensation') {
      this.synthSagaCompensationChime(ctx, this.masterGain, now, gainScale);
      return;
    }
    if (kind === 'tour_waypoint') {
      this.synthTourWaypointCue(ctx, this.masterGain, now, gainScale);
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    this.setDocumentHidden(document.hidden);
  };

  private readonly handleModalPause = (ev: Event): void => {
    const paused = Boolean((ev as CustomEvent<{ paused?: boolean }>).detail?.paused);
    this.setModalPaused(paused);
  };

  private attachLifecycleListeners(): void {
    if (this.listenersAttached) return;
    this.listenersAttached = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('tvt:pause-bg-webgl', this.handleModalPause);
    }
  }

  private detachLifecycleListeners(): void {
    if (!this.listenersAttached) return;
    this.listenersAttached = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('tvt:pause-bg-webgl', this.handleModalPause);
    }
  }

  private ensureAudioGraph(): boolean {
    if (this.ctx) return true;
    const ctx = this.audioContextFactory();
    if (!ctx) return false;

    try {
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.connect(ctx.destination);

      // Subtle architectural vault archive bed: warm low-pass filtered brass/stone resonance
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(210, ctx.currentTime);
      filter.Q.setValueAtTime(0.85, ctx.currentTime);

      const bedGain = ctx.createGain();
      bedGain.gain.setValueAtTime(0.032, ctx.currentTime);

      const oscA = ctx.createOscillator();
      oscA.type = 'sine';
      oscA.frequency.setValueAtTime(55.0, ctx.currentTime); // A1 archive hum

      const oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.setValueAtTime(82.41, ctx.currentTime); // E2 warm fifth

      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(bedGain);
      bedGain.connect(master);

      oscA.start();
      oscB.start();

      // Short procedural noise buffer for crisp horological escapement click transient
      let noiseBuf: AudioBuffer | null = null;
      if (typeof ctx.createBuffer === 'function') {
        const sampleRate = ctx.sampleRate || 44100;
        const len = Math.max(64, Math.floor(sampleRate * 0.035));
        noiseBuf = ctx.createBuffer(1, len, sampleRate);
        const ch = noiseBuf.getChannelData(0);
        // Deterministic LCG noise (zero Math.random unpredictability)
        let seed = 0x51a7c3;
        for (let i = 0; i < len; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          const env = Math.exp((-i / len) * 6.5);
          ch[i] = ((seed / 0xffffffff) * 2 - 1) * env;
        }
      }

      this.ctx = ctx;
      this.masterGain = master;
      this.bedGain = bedGain;
      this.bedOscA = oscA;
      this.bedOscB = oscB;
      this.bedFilter = filter;
      this.noiseBuffer = noiseBuf;
      return true;
    } catch {
      try {
        void ctx.close?.();
      } catch {
        /* ignore close error */
      }
      return false;
    }
  }

  private syncOutputState(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const shouldPlay = this.isAudible();

    try {
      this.masterGain.gain.cancelScheduledValues?.(now);
      if (shouldPlay) {
        this.masterGain.gain.setTargetAtTime(0.65, now, 0.06);
        if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
          void this.ctx.resume().catch(() => undefined);
        }
      } else {
        this.masterGain.gain.setTargetAtTime(0.0001, now, 0.025);
        if (this.ctx.state === 'running' && typeof this.ctx.suspend === 'function') {
          void this.ctx.suspend().catch(() => undefined);
        }
      }
    } catch {
      /* ignore Web Audio transition errors in synthetic runtimes */
    }
  }

  private synthEscapementTick(
    ctx: AudioContext,
    dest: AudioNode,
    now: number,
    scale: number,
  ): void {
    // 1. Crisp brass escapement micro-ping
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.028);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.042 * scale, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.042);

    // 2. Filtered impulse click (WAL append mechanical detent)
    if (this.noiseBuffer && typeof ctx.createBufferSource === 'function') {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2900, now);
      bp.Q.setValueAtTime(2.8, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.035 * scale, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      src.start(now);
    }
  }

  private synthCrashAlert(
    ctx: AudioContext,
    dest: AudioNode,
    now: number,
    scale: number,
  ): void {
    // Damped twin industrial vault fault pulse (non-harsh brass warning)
    const freqs = [220, 164.81];
    freqs.forEach((f, idx) => {
      const t0 = now + idx * 0.14;
      const osc = ctx.createOscillator();
      const flt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t0);
      osc.frequency.exponentialRampToValueAtTime(f * 0.88, t0 + 0.12);
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(620, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.055 * scale, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
      osc.connect(flt);
      flt.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.14);
    });
  }

  private synthReplayShimmer(
    ctx: AudioContext,
    dest: AudioNode,
    now: number,
    scale: number,
  ): void {
    // Deterministic replay rewind shimmer: rising crystalline arpeggio
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.008, t0 + 0.22);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.038 * scale, t0 + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
      osc.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.26);
    });
  }

  private synthCommitChime(
    ctx: AudioContext,
    dest: AudioNode,
    now: number,
    scale: number,
  ): void {
    // Resolved bronze vault checkpoint commit chord (C5 + G5 + D6 warm chime)
    const chord = [523.25, 783.99, 1174.66];
    chord.forEach((freq, idx) => {
      const t0 = now + idx * 0.032;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.044 * scale * (1 - idx * 0.16), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
      osc.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    });
  }

  private synthSagaCompensationChime(
    ctx: AudioContext,
    dest: AudioNode,
    now: number,
    scale: number,
  ): void {
    // LIFO reverse-unwind 3-step descending amber chime (G5 -> E5 -> C5)
    const notes = [783.99, 659.25, 523.25];
    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.075;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.042 * scale, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
      osc.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    });
  }

  private synthTourWaypointCue(
    ctx: AudioContext,
    dest: AudioNode,
    now: number,
    scale: number,
  ): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.09);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.024 * scale, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.enabled = false;
    this.detachLifecycleListeners();

    try {
      this.bedOscA?.stop();
      this.bedOscB?.stop();
      this.bedOscA?.disconnect();
      this.bedOscB?.disconnect();
      this.bedFilter?.disconnect();
      this.bedGain?.disconnect();
      this.masterGain?.disconnect();
    } catch {
      /* ignore teardown errors */
    }

    const ctx = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.bedGain = null;
    this.bedOscA = null;
    this.bedOscB = null;
    this.bedFilter = null;
    this.noiseBuffer = null;

    if (ctx && typeof ctx.close === 'function') {
      try {
        void ctx.close().catch(() => undefined);
      } catch {
        /* ignore close errors */
      }
    }
  }
}
