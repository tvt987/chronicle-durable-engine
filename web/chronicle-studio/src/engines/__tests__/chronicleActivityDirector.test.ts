import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHRONICLE_ACTIVITY_PHASES,
  ChronicleActivityDirector,
  getChroniclePhaseSpec,
  getNextChroniclePhaseId,
} from '../chronicleActivityDirector';
import { CHRONICLE_TOUR_STOPS } from '../chronicleGuidedTour';

const STUDIO_ROOT = process.cwd();
const SRC_DIR = resolve(STUDIO_ROOT, 'src');

describe('Chronicle Living World Activity Director (Wave 21C Horological Automata)', () => {
  it('defines exactly 4 bilingual phases with positive durations, zero UI emojis, and zero human SRE references', () => {
    expect(CHRONICLE_ACTIVITY_PHASES).toHaveLength(4);
    expect(CHRONICLE_ACTIVITY_PHASES.map((p) => p.id)).toEqual([
      'log_append',
      'worker_crash',
      'event_replay',
      'zero_loss_ok',
    ]);

    const emojiRx = /\p{Extended_Pictographic}/u;
    const humanRefRx = /\b(?:sre|engineer|architect|human|kỹ sư|kiến trúc sư)\b/i;
    for (const phase of CHRONICLE_ACTIVITY_PHASES) {
      expect(phase.labelEn.trim().length).toBeGreaterThan(0);
      expect(phase.labelVi.trim().length).toBeGreaterThan(0);
      expect(phase.statusEn.trim().length).toBeGreaterThan(10);
      expect(phase.statusVi.trim().length).toBeGreaterThan(10);
      expect(phase.durationSec).toBeGreaterThanOrEqual(4);
      expect(emojiRx.test(phase.labelEn)).toBe(false);
      expect(emojiRx.test(phase.labelVi)).toBe(false);
      expect(emojiRx.test(phase.statusEn)).toBe(false);
      expect(emojiRx.test(phase.statusVi)).toBe(false);
      expect(humanRefRx.test(phase.statusEn)).toBe(false);
      expect(humanRefRx.test(phase.statusVi)).toBe(false);
    }
  });

  it('wraps getNextChroniclePhaseId cleanly across the 4-phase choreography cycle', () => {
    expect(getNextChroniclePhaseId('log_append')).toBe('worker_crash');
    expect(getNextChroniclePhaseId('worker_crash')).toBe('event_replay');
    expect(getNextChroniclePhaseId('event_replay')).toBe('zero_loss_ok');
    expect(getNextChroniclePhaseId('zero_loss_ok')).toBe('log_append');
  });

  it('starts in log_append with autoCycle enabled and clamps dt <= 0.05s per tick', () => {
    const director = new ChronicleActivityDirector();
    const initial = director.getSnapshot();
    expect(initial.phaseId).toBe('log_append');
    expect(initial.autoCycle).toBe(true);
    expect(initial.phaseElapsedSec).toBe(0);

    // Passing a huge delta (e.g. tab resume spike) must strictly clamp to 0.05s
    const transitioned = director.advance(12.5);
    expect(transitioned).toBe(false);
    expect(director.getSnapshot().phaseElapsedSec).toBeCloseTo(0.05, 5);

    // Non-positive or NaN dt is safely ignored
    expect(director.advance(0)).toBe(false);
    expect(director.advance(-1)).toBe(false);
    expect(director.advance(Number.NaN)).toBe(false);
  });

  it('auto-cycles sequentially through all 4 phases and increments cycleCount on wrap', () => {
    const director = new ChronicleActivityDirector('log_append', true);
    const seen: string[] = [director.getPhaseId()];

    // Advance in 0.05s ticks until completing a full 4-phase loop (~25s = 500 ticks)
    for (let i = 0; i < 600; i++) {
      if (director.advance(0.05)) {
        seen.push(director.getPhaseId());
        if (director.getSnapshot().cycleCount >= 1) break;
      }
    }

    expect(seen).toEqual([
      'log_append',
      'worker_crash',
      'event_replay',
      'zero_loss_ok',
      'log_append',
    ]);
    expect(director.getSnapshot().cycleCount).toBe(1);
  });

  it('supports manual phase selection, auto-cycle pause/toggle, stepNext, and reset', () => {
    const director = new ChronicleActivityDirector();

    const replaySnap = director.setPhase('event_replay', {
      pauseAutoCycle: true,
      snapPose: true,
    });
    expect(replaySnap.phaseId).toBe('event_replay');
    expect(replaySnap.autoCycle).toBe(false);
    expect(replaySnap.pose.replayWaveActive).toBe(1.0);
    expect(replaySnap.pose.packetSpeed).toBeGreaterThan(2.0);
    expect(replaySnap.pose.stylusSweepSpeed).toBeLessThan(0);

    // Advancing while autoCycle is false never transitions away from chosen phase
    for (let i = 0; i < 200; i++) {
      expect(director.advance(0.05)).toBe(false);
    }
    expect(director.getPhaseId()).toBe('event_replay');

    const nextSnap = director.stepNext();
    expect(nextSnap.phaseId).toBe('zero_loss_ok');

    const toggleOn = director.toggleAutoCycle();
    expect(toggleOn.autoCycle).toBe(true);

    const resetSnap = director.reset();
    expect(resetSnap.phaseId).toBe('log_append');
    expect(resetSnap.autoCycle).toBe(true);
    expect(resetSnap.cycleCount).toBe(0);
    expect(resetSnap.phaseElapsedSec).toBe(0);
  });

  it('converges horological automata poses cleanly for Worker Crash, Event Replay, and Zero-Loss OK', () => {
    const director = new ChronicleActivityDirector('log_append', false);

    director.setPhase('worker_crash');
    for (let i = 0; i < 40; i++) director.advance(0.05);
    const crashPose = director.getPose();
    expect(crashPose.podFaulted).toBeGreaterThan(0.95);
    expect(crashPose.stylusRewindArc).toBeGreaterThan(0.95);
    expect(crashPose.chronometerGearRpm).toBeLessThan(-1.2);
    expect(crashPose.craneEngageDepth).toBeGreaterThan(0.95);
    expect(crashPose.podTilt).toBeGreaterThan(0.25);

    director.setPhase('event_replay');
    for (let i = 0; i < 40; i++) director.advance(0.05);
    const replayPose = director.getPose();
    expect(replayPose.replayWaveActive).toBeGreaterThan(0.95);
    expect(replayPose.podFaulted).toBeLessThan(0.05);
    expect(replayPose.podRestored).toBeGreaterThan(0.8);
    expect(replayPose.stylusSweepSpeed).toBeLessThan(-1.5);
    expect(replayPose.pneumaticRailDir).toBeGreaterThan(1.2);

    director.setPhase('zero_loss_ok');
    for (let i = 0; i < 40; i++) director.advance(0.05);
    const okPose = director.getPose();
    expect(okPose.verificationCrownScale).toBeGreaterThan(0.95);
    expect(okPose.chronometerGearRpm).toBeGreaterThan(0.7);
    expect(okPose.stylusRewindArc).toBeLessThan(0.05);
    expect(okPose.vaultSealIntensity).toBeGreaterThan(1.3);

    expect(getChroniclePhaseSpec('zero_loss_ok').accentHex).toBe('#10b981');
  });

  it('frames Stop 01 on Brass WAL-Recorder Arm & Replay Console with zero human references in guided tour', () => {
    const stop01 = CHRONICLE_TOUR_STOPS[0];
    expect(stop01.id).toBe('wal_recorder_console');
    expect(stop01.labelEn).toContain('Brass WAL-Recorder Arm');
    expect(stop01.labelEn).toContain('Replay Console');
    expect(stop01.labelVi).toContain('WAL');

    const humanRefRx = /\b(?:sre|engineer|architect|human|kỹ sư|kiến trúc sư)\b/i;
    for (const stop of CHRONICLE_TOUR_STOPS) {
      expect(humanRefRx.test(stop.labelEn)).toBe(false);
      expect(humanRefRx.test(stop.labelVi)).toBe(false);
      expect(humanRefRx.test(stop.shortEn)).toBe(false);
      expect(humanRefRx.test(stop.shortVi)).toBe(false);
      expect(humanRefRx.test(stop.captionEn)).toBe(false);
      expect(humanRefRx.test(stop.captionVi)).toBe(false);
    }
  });

  it('enforces Wave 21C Three.js invariants in livingChronicleActors.ts (zero human geometry, zero PointLights, horological automata & full disposal)', () => {
    const actorsSrc = readFileSync(join(SRC_DIR, 'graphics/livingChronicleActors.ts'), 'utf8');
    expect(actorsSrc).not.toContain('new THREE.PointLight');
    expect(actorsSrc).not.toContain('principal-reliability-engineer');
    expect(actorsSrc).not.toContain('hairCap');
    expect(actorsSrc).not.toContain('headGroup');
    expect(actorsSrc).not.toContain('eyeLeftGroup');
    expect(actorsSrc).not.toContain('AuditTablet');
    expect(actorsSrc).toContain('horological-brass-wal-recorder');
    expect(actorsSrc).toContain('pneumatic-capsule-rail-and-failover-crane');
    expect(actorsSrc).toContain('self-healing-failover-relay-crane');
    expect(actorsSrc).toContain('DisposableRegistry');
    expect(actorsSrc).toContain('this.registry.disposeAll()');
  });
});
