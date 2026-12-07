import * as THREE from 'three';
import {
  ChronicleActivityDirector,
  CHRONICLE_ACTIVITY_PHASES,
  type ChronicleActivityPhaseId,
} from '../engines/chronicleActivityDirector';
import type { WorkflowStatus } from '../engines/chronicleEngine';
import { DisposableRegistry } from './proceduralPbrFoundry';
import type { LightingPreset } from './chronicleVaultScene';

export interface LivingChronicleActorsMaterials {
  bronzeMat: THREE.MeshStandardMaterial;
  brassMat: THREE.MeshStandardMaterial;
  titaniumMat: THREE.MeshStandardMaterial;
}

export interface ChronicleWorkflowVisualContext {
  workflowStatus: WorkflowStatus;
  activeStageIndex: number;
  hasReplayed: boolean;
  hashChainValid: boolean;
}

interface ReplayWaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  phaseOffset: number;
  baseRadius: number;
}

interface PneumaticCapsuleUnit {
  group: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  phaseOffset: number;
}

const STAGE_SPACING = 2.38;
const STAGE_START_X = -5.95;

function createConsoleScreenTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0c131d';
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 24; x < 512; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 42);
      ctx.lineTo(x, 232);
      ctx.stroke();
    }
    for (let y = 52; y < 236; y += 28) {
      ctx.beginPath();
      ctx.moveTo(16, y);
      ctx.lineTo(496, y);
      ctx.stroke();
    }

    ctx.strokeStyle = '#d8b268';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, 496, 240);

    ctx.fillStyle = '#182436';
    ctx.fillRect(10, 10, 492, 34);
    ctx.fillStyle = '#f4d078';
    ctx.font = '700 16px "Consolas", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHRONICLE // WAL RECORDER & REPLAY CONSOLE', 22, 27);

    ctx.fillStyle = '#34d399';
    ctx.font = '700 13px "Consolas", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('0 DUP SEAL', 488, 27);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px "Consolas", monospace';
    ctx.fillText('IMMUTABLE SHA-256 CHECKPOINT DRUMS', 22, 62);

    const blocks = ['#01', '#02', '#03', '#04', '#05', '#06'];
    blocks.forEach((lbl, i) => {
      const bx = 22 + i * 78;
      ctx.fillStyle = i === 2 ? 'rgba(34, 211, 238, 0.28)' : 'rgba(16, 185, 129, 0.22)';
      ctx.fillRect(bx, 74, 68, 36);
      ctx.strokeStyle = i === 2 ? '#22d3ee' : '#10b981';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, 74, 68, 36);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 13px "Consolas", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, bx + 34, 92);
    });

    ctx.textAlign = 'left';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 12px "Consolas", monospace';
    ctx.fillText('HOROLOGICAL ESCAPEMENT & PNEUMATIC RELAY', 22, 134);

    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 22; x <= 326; x += 6) {
      const t = (x - 22) / 304;
      const y = 172 - Math.sin(t * Math.PI * 6) * 18 - Math.cos(t * Math.PI * 12) * 6;
      if (x === 22) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(216, 178, 104, 0.16)';
    ctx.fillRect(344, 146, 146, 78);
    ctx.strokeStyle = '#d8b268';
    ctx.lineWidth = 2;
    ctx.strokeRect(344, 146, 146, 78);

    ctx.fillStyle = '#f8ecd5';
    ctx.font = '700 14px "Consolas", monospace';
    ctx.fillText('WAL: SYNCED', 356, 168);
    ctx.fillStyle = '#34d399';
    ctx.fillText('EPOCH: #02', 356, 190);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('LOSS: 0.00%', 356, 212);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(22, 206, 304, 18);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(22, 206, 256, 18);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Wave 21C Context-Authentic Non-Human Horological Automata for Chronicle Durable Execution Vault:
 * 1. Articulated Horological Brass WAL-Recorder Stylus Arm & Spinning SHA-256 Chronometer Gear Train
 * 2. Overhead Automated Event-Capsule Pneumatic Rail Shuttle & Self-Healing Failover Relay Crane
 * 3. Illuminated WAL Replay Console, Crash-Recovery Worker Pod, Replay Wave Rings & Guard Beams
 * Strictly ZERO human figures, ZERO PointLights, ZERO per-frame allocations, complete GPU disposal.
 */
export class LivingChronicleActors {
  public readonly rootGroup = new THREE.Group();

  private readonly registry = new DisposableRegistry();
  private readonly director = new ChronicleActivityDirector('log_append', true);

  // Shared sculpted obsidian & ruby horological accents
  private readonly obsidianMat: THREE.MeshStandardMaterial;
  private readonly rubyJewelMat: THREE.MeshStandardMaterial;

  // Primary Non-Human Actor: Horological Brass WAL-Recorder Stylus Arm & SHA-256 Chronometer Gear
  private readonly walRecorderGroup = new THREE.Group();
  private readonly masterGearGroup = new THREE.Group();
  private readonly escapementGearGroup = new THREE.Group();
  private readonly balanceWheelGroup = new THREE.Group();
  private readonly walPlatenDrum = new THREE.Group();
  private readonly stylusTurretPivot = new THREE.Group();
  private readonly stylusShoulderPivot = new THREE.Group();
  private readonly stylusElbowPivot = new THREE.Group();
  private readonly stylusWristPivot = new THREE.Group();
  private readonly stylusOpticalMat: THREE.MeshStandardMaterial;
  private readonly stylusBeamMesh: THREE.Mesh;
  private readonly stylusBeamMat: THREE.MeshStandardMaterial;
  private readonly chronometerRingMat: THREE.MeshStandardMaterial;
  private readonly walCollarMat: THREE.MeshStandardMaterial;
  private readonly rewindArcCoreMat: THREE.MeshStandardMaterial;
  private readonly rewindArcSheathMat: THREE.MeshStandardMaterial;

  // Secondary Non-Human Actor: Pneumatic Event-Capsule Rail & Self-Healing Failover Relay Crane
  private readonly pneumaticGantryGroup = new THREE.Group();
  private readonly pneumaticCapsules: PneumaticCapsuleUnit[] = [];
  private readonly failoverCraneGroup = new THREE.Group();
  private readonly craneMastGroup = new THREE.Group();
  private readonly craneProngPivots: THREE.Group[] = [];
  private readonly craneLensMat: THREE.MeshStandardMaterial;
  private readonly craneBeaconMat: THREE.MeshStandardMaterial;
  private readonly craneBeamMesh: THREE.Mesh;
  private readonly craneBeamMat: THREE.MeshStandardMaterial;

  // Event Log & Snapshot Console rigs
  private readonly consoleGroup = new THREE.Group();
  private readonly consoleScreenMat: THREE.MeshStandardMaterial;
  private readonly consoleHoloRing: THREE.Mesh;
  private readonly consoleHoloMat: THREE.MeshStandardMaterial;
  private readonly consolePhasePadMats: THREE.MeshStandardMaterial[] = [];

  // Crash-Recovery Worker Pod rigs
  private readonly workerPodRoot = new THREE.Group();
  private readonly workerPodBody = new THREE.Group();
  private readonly podCoreMat: THREE.MeshStandardMaterial;
  private readonly podGyroOuter: THREE.Mesh;
  private readonly podGyroInner: THREE.Mesh;
  private readonly podGyroMat: THREE.MeshStandardMaterial;
  private readonly podScanRing: THREE.Mesh;
  private readonly podScanMat: THREE.MeshStandardMaterial;
  private readonly podAlertRing: THREE.Mesh;
  private readonly podAlertMat: THREE.MeshStandardMaterial;

  // Deterministic Replay Wave Rings sweeping across the 6-Stage Ledger Bridge
  private readonly replayWaveRings: ReplayWaveRing[] = [];

  // Floating Idempotency Guard Beams & Snapshot Vault Seals
  private readonly guardBeamCoreMat: THREE.MeshStandardMaterial;
  private readonly guardBeamSheathMat: THREE.MeshStandardMaterial;
  private readonly vaultSealCoreGroup = new THREE.Group();
  private readonly vaultSealPodGroup = new THREE.Group();
  private readonly vaultSealConsoleGroup = new THREE.Group();
  private readonly vaultSealMat: THREE.MeshStandardMaterial;
  private readonly vaultSealCrystalMat: THREE.MeshStandardMaterial;

  // Streaming Event Packets (1 InstancedMesh = 1 drawCall)
  private readonly packetInstances: THREE.InstancedMesh;
  private readonly packetCount = 18;
  private readonly beamCurveA: THREE.CatmullRomCurve3;
  private readonly beamCurveB: THREE.CatmullRomCurve3;

  // Pre-allocated scratch helpers (zero allocations inside update!)
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColorA = new THREE.Color();
  private readonly tmpColorB = new THREE.Color();
  private readonly tmpVecA = new THREE.Vector3();
  private readonly colorGold = new THREE.Color(0xe6a82e);
  private readonly colorCrimson = new THREE.Color(0xf42a48);
  private readonly colorCyan = new THREE.Color(0x06c8e8);
  private readonly colorEmerald = new THREE.Color(0x08c474);
  private readonly colorAmber = new THREE.Color(0xf59e0b);
  private readonly colorWhite = new THREE.Color(0xffffff);

  private packetPhase = 0;
  private waveSweepClock = 0;
  private gearAngleRad = 0;
  private capsuleTrackPhase = 0;
  private stylusSweepClock = 0;
  private craneX = STAGE_START_X + STAGE_SPACING * 2;
  private currentPhaseId: ChronicleActivityPhaseId = 'log_append';
  private lightingPreset: LightingPreset = 'atelier';
  private workflowContext: ChronicleWorkflowVisualContext = {
    workflowStatus: 'COMPLETED',
    activeStageIndex: 2,
    hasReplayed: true,
    hashChainValid: true,
  };

  public constructor(sharedMaterials: LivingChronicleActorsMaterials) {
    this.rootGroup.name = 'living-chronicle-automata';
    this.rootGroup.userData.isHeroSubject = true;

    const { bronzeMat, brassMat, titaniumMat } = sharedMaterials;

    this.obsidianMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#191c24',
        roughness: 0.28,
        metalness: 0.68,
      }),
    );
    this.rubyJewelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#e11d48',
        emissive: '#9f1239',
        emissiveIntensity: 0.72,
        roughness: 0.14,
        metalness: 0.32,
      }),
    );

    // 1. Primary Non-Human Actor: Articulated Horological Brass WAL-Recorder Stylus Arm & SHA-256 Chronometer Gear
    const wal = this.buildHorologicalWalRecorder(bronzeMat, brassMat, titaniumMat);
    this.stylusOpticalMat = wal.stylusOpticalMat;
    this.stylusBeamMesh = wal.stylusBeamMesh;
    this.stylusBeamMat = wal.stylusBeamMat;
    this.chronometerRingMat = wal.chronometerRingMat;
    this.walCollarMat = wal.walCollarMat;
    this.rewindArcCoreMat = wal.rewindArcCoreMat;
    this.rewindArcSheathMat = wal.rewindArcSheathMat;
    this.rootGroup.add(this.walRecorderGroup);

    // 2. Secondary Non-Human Actor: Automated Event-Capsule Pneumatic Rail Shuttle & Self-Healing Failover Relay Crane
    const rail = this.buildPneumaticRailAndFailoverCrane(bronzeMat, brassMat, titaniumMat);
    this.craneLensMat = rail.craneLensMat;
    this.craneBeaconMat = rail.craneBeaconMat;
    this.craneBeamMesh = rail.craneBeamMesh;
    this.craneBeamMat = rail.craneBeamMat;
    this.rootGroup.add(this.pneumaticGantryGroup);

    // 3. Illuminated Event Log & Snapshot Console (paired right beside WAL-Recorder Arm)
    const con = this.buildEventReplayConsole(bronzeMat, brassMat, titaniumMat);
    this.consoleScreenMat = con.screenMat;
    this.consoleHoloRing = con.holoRing;
    this.consoleHoloMat = con.holoMat;
    this.rootGroup.add(this.consoleGroup);

    // 4. Crash-Recovery Worker Pod & Checkpoint Dock (front-center promenade)
    const pod = this.buildCrashRecoveryWorkerPod(bronzeMat, brassMat, titaniumMat);
    this.podCoreMat = pod.coreMat;
    this.podGyroOuter = pod.gyroOuter;
    this.podGyroInner = pod.gyroInner;
    this.podGyroMat = pod.gyroMat;
    this.podScanRing = pod.scanRing;
    this.podScanMat = pod.scanMat;
    this.podAlertRing = pod.alertRing;
    this.podAlertMat = pod.alertMat;
    this.rootGroup.add(this.workerPodRoot);

    // 5. Glowing Golden-Cyan Deterministic Replay Wave Rings along 6-Stage Bridge
    this.buildDeterministicReplayWaves();

    // 6. Floating Idempotency Guard Beams & Snapshot Vault Seal Crowns
    const guard = this.buildIdempotencyGuardAndSeals(brassMat);
    this.guardBeamCoreMat = guard.beamCoreMat;
    this.guardBeamSheathMat = guard.beamSheathMat;
    this.vaultSealMat = guard.sealMat;
    this.vaultSealCrystalMat = guard.crystalMat;
    this.beamCurveA = guard.curveA;
    this.beamCurveB = guard.curveB;

    // 7. 18 Streaming Event Packets (1 InstancedMesh = 1 drawCall)
    this.packetInstances = this.buildEventPacketStream();
    this.rootGroup.add(this.packetInstances);

    this.setPhase('log_append', true);
    this.update(0.016, 0.25);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    return this.registry.track(geo);
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    return this.registry.track(mat);
  }

  private buildHorologicalWalRecorder(
    bronzeMat: THREE.MeshStandardMaterial,
    brassMat: THREE.MeshStandardMaterial,
    titaniumMat: THREE.MeshStandardMaterial,
  ): {
    stylusOpticalMat: THREE.MeshStandardMaterial;
    stylusBeamMesh: THREE.Mesh;
    stylusBeamMat: THREE.MeshStandardMaterial;
    chronometerRingMat: THREE.MeshStandardMaterial;
    walCollarMat: THREE.MeshStandardMaterial;
    rewindArcCoreMat: THREE.MeshStandardMaterial;
    rewindArcSheathMat: THREE.MeshStandardMaterial;
  } {
    this.walRecorderGroup.name = 'horological-brass-wal-recorder';
    this.walRecorderGroup.position.set(-4.16, 0.0, 3.3);
    this.walRecorderGroup.rotation.y = 0.22;
    this.walRecorderGroup.userData.isHeroSubject = true;

    // A. Grounded Stepped Octagonal Obsidian & Brass Plinth
    const lowerBase = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.84, 0.94, 0.14, 8)),
      bronzeMat,
    );
    lowerBase.position.y = 0.07;
    lowerBase.castShadow = true;
    lowerBase.receiveShadow = true;
    this.walRecorderGroup.add(lowerBase);

    const baseRim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.86, 0.032, 10, 32)),
      brassMat,
    );
    baseRim.rotation.x = Math.PI / 2;
    baseRim.position.y = 0.145;
    this.walRecorderGroup.add(baseRim);

    const upperBase = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.68, 0.76, 0.12, 8)),
      this.obsidianMat,
    );
    upperBase.position.y = 0.2;
    upperBase.castShadow = true;
    upperBase.receiveShadow = true;
    this.walRecorderGroup.add(upperBase);

    // 4 machined brass radial floor buttresses (1 InstancedMesh)
    const buttressGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.28, 0.26));
    const buttressInst = new THREE.InstancedMesh(buttressGeo, brassMat, 4);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      this.dummy.position.set(Math.cos(ang) * 0.66, 0.22, Math.sin(ang) * 0.66);
      this.dummy.rotation.set(0, -ang + Math.PI / 2, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      buttressInst.setMatrixAt(i, this.dummy.matrix);
    }
    buttressInst.instanceMatrix.needsUpdate = true;
    buttressInst.castShadow = true;
    this.walRecorderGroup.add(buttressInst);

    // B. Fluted Obsidian Chronometer Pedestal Drum
    const pedestalDrum = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.5, 0.56, 0.78, 24)),
      this.obsidianMat,
    );
    pedestalDrum.position.y = 0.65;
    pedestalDrum.castShadow = true;
    pedestalDrum.receiveShadow = true;
    this.walRecorderGroup.add(pedestalDrum);

    // 6 vertical fluted brass ribs around pedestal (1 InstancedMesh)
    const fluteGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 0.74, 0.07));
    const fluteInst = new THREE.InstancedMesh(fluteGeo, brassMat, 6);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      this.dummy.position.set(Math.cos(ang) * 0.525, 0.65, Math.sin(ang) * 0.525);
      this.dummy.rotation.set(0, -ang, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      fluteInst.setMatrixAt(i, this.dummy.matrix);
    }
    fluteInst.instanceMatrix.needsUpdate = true;
    this.walRecorderGroup.add(fluteInst);

    const upperBrassRing = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.54, 0.036, 10, 32)),
      brassMat,
    );
    upperBrassRing.rotation.x = Math.PI / 2;
    upperBrassRing.position.y = 1.02;
    this.walRecorderGroup.add(upperBrassRing);

    const walCollarMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#0e332a',
        emissive: '#10b981',
        emissiveIntensity: 1.1,
        roughness: 0.2,
        metalness: 0.5,
      }),
    );
    const walOpticalCollar = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.535, 0.022, 10, 32)),
      walCollarMat,
    );
    walOpticalCollar.rotation.x = Math.PI / 2;
    walOpticalCollar.position.y = 0.93;
    this.walRecorderGroup.add(walOpticalCollar);

    // Miniature Revolving WAL Platen Drum mounted on right bracket (engraving reference drum)
    const platenBracket = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.46, 0.07, 0.22)),
      bronzeMat,
    );
    platenBracket.position.set(0.62, 0.88, -0.14);
    this.walRecorderGroup.add(platenBracket);

    this.walPlatenDrum.position.set(0.72, 1.06, -0.14);
    this.walRecorderGroup.add(this.walPlatenDrum);

    const platenCore = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.28, 20)),
      this.obsidianMat,
    );
    platenCore.rotation.z = Math.PI / 2;
    this.walPlatenDrum.add(platenCore);

    const platenRingGeo = this.trackGeo(new THREE.TorusGeometry(0.215, 0.016, 8, 24));
    [-0.1, 0, 0.1].forEach((xOff) => {
      const band = new THREE.Mesh(platenRingGeo, brassMat);
      band.rotation.y = Math.PI / 2;
      band.position.x = xOff;
      this.walPlatenDrum.add(band);
    });

    // C. Front Openwork Swiss SHA-256 Chronometer Gear Train (facing camera at +Z!)
    const bridgeBar = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.96, 0.075, 0.08)),
      brassMat,
    );
    bridgeBar.position.set(0.02, 0.68, 0.53);
    this.walRecorderGroup.add(bridgeBar);

    const chronometerRingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1b3830',
        emissive: '#e6a82e',
        emissiveIntensity: 1.15,
        roughness: 0.2,
        metalness: 0.45,
      }),
    );
    const chronoHalo = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.455, 0.024, 10, 36)),
      chronometerRingMat,
    );
    chronoHalo.position.set(0, 0.68, 0.55);
    this.walRecorderGroup.add(chronoHalo);

    // Master 20-Tooth SHA-256 Chronometer Gear
    this.masterGearGroup.position.set(0, 0.68, 0.6);
    this.walRecorderGroup.add(this.masterGearGroup);

    const masterRim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.39, 0.036, 10, 32)),
      brassMat,
    );
    masterRim.castShadow = true;
    this.masterGearGroup.add(masterRim);

    const masterInnerRing = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.26, 0.022, 8, 24)),
      this.obsidianMat,
    );
    this.masterGearGroup.add(masterInnerRing);

    const spokeGeo = this.trackGeo(new THREE.BoxGeometry(0.74, 0.044, 0.032));
    const spokeA = new THREE.Mesh(spokeGeo, brassMat);
    const spokeB = new THREE.Mesh(spokeGeo, brassMat);
    spokeB.rotation.z = Math.PI / 2;
    this.masterGearGroup.add(spokeA, spokeB);

    const masterHub = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.105, 0.115, 0.068, 18)),
      titaniumMat,
    );
    masterHub.rotation.x = Math.PI / 2;
    this.masterGearGroup.add(masterHub);

    const masterRuby = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.056, 12, 10)),
      this.rubyJewelMat,
    );
    masterRuby.position.z = 0.035;
    masterRuby.scale.set(1, 1, 0.55);
    this.masterGearGroup.add(masterRuby);

    // 20 Precision Instanced Chamfered Brass Teeth on Master Gear (1 drawCall!)
    const masterToothGeo = this.trackGeo(new THREE.BoxGeometry(0.042, 0.088, 0.048));
    const masterTeethInst = new THREE.InstancedMesh(masterToothGeo, brassMat, 20);
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2;
      this.dummy.position.set(Math.cos(ang) * 0.435, Math.sin(ang) * 0.435, 0);
      this.dummy.rotation.set(0, 0, ang - Math.PI / 2);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      masterTeethInst.setMatrixAt(i, this.dummy.matrix);
    }
    masterTeethInst.instanceMatrix.needsUpdate = true;
    this.masterGearGroup.add(masterTeethInst);

    // Meshing 12-Tooth Escapement Pinion Gear (counter-rotating upper right)
    this.escapementGearGroup.position.set(0.47, 1.0, 0.61);
    this.walRecorderGroup.add(this.escapementGearGroup);

    const pinionRim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.2, 0.026, 8, 24)),
      brassMat,
    );
    this.escapementGearGroup.add(pinionRim);

    const pinionSpokeGeo = this.trackGeo(new THREE.BoxGeometry(0.38, 0.032, 0.026));
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Mesh(pinionSpokeGeo, brassMat);
      sp.rotation.z = (i * Math.PI) / 3;
      this.escapementGearGroup.add(sp);
    }
    const pinionRuby = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.042, 10, 8)),
      this.rubyJewelMat,
    );
    pinionRuby.position.z = 0.022;
    pinionRuby.scale.set(1, 1, 0.6);
    this.escapementGearGroup.add(pinionRuby);

    const pinionToothGeo = this.trackGeo(new THREE.BoxGeometry(0.036, 0.068, 0.042));
    const pinionTeethInst = new THREE.InstancedMesh(pinionToothGeo, brassMat, 12);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      this.dummy.position.set(Math.cos(ang) * 0.236, Math.sin(ang) * 0.236, 0);
      this.dummy.rotation.set(0, 0, ang - Math.PI / 2);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      pinionTeethInst.setMatrixAt(i, this.dummy.matrix);
    }
    pinionTeethInst.instanceMatrix.needsUpdate = true;
    this.escapementGearGroup.add(pinionTeethInst);

    // Oscillating Swiss Balance Wheel & Hairspring Hub (upper left)
    this.balanceWheelGroup.position.set(-0.42, 1.0, 0.62);
    this.walRecorderGroup.add(this.balanceWheelGroup);

    const balRim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.165, 0.018, 8, 24)),
      brassMat,
    );
    this.balanceWheelGroup.add(balRim);

    const balArm = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.32, 0.026, 0.022)),
      titaniumMat,
    );
    this.balanceWheelGroup.add(balArm);

    const balSpring = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.065, 0.012, 8, 20)),
      chronometerRingMat,
    );
    this.balanceWheelGroup.add(balSpring);

    // D. Articulated 3-Axis Swiss Brass & Obsidian WAL-Recorder Stylus Arm
    this.stylusTurretPivot.position.set(0, 1.06, 0);
    this.walRecorderGroup.add(this.stylusTurretPivot);

    const turretDrum = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.4, 0.46, 0.2, 24)),
      brassMat,
    );
    turretDrum.position.y = 0.1;
    turretDrum.castShadow = true;
    this.stylusTurretPivot.add(turretDrum);

    const yokeCheekGeo = this.trackGeo(new THREE.BoxGeometry(0.075, 0.32, 0.34));
    [-0.17, 0.17].forEach((xOff) => {
      const cheek = new THREE.Mesh(yokeCheekGeo, this.obsidianMat);
      cheek.position.set(xOff, 0.28, 0);
      cheek.castShadow = true;
      this.stylusTurretPivot.add(cheek);

      const cap = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 14)),
        brassMat,
      );
      cap.rotation.z = Math.PI / 2;
      cap.position.set(xOff * 1.24, 0.36, 0);
      this.stylusTurretPivot.add(cap);
    });

    const stylusOpticalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ecfdf5',
        emissive: '#10b981',
        emissiveIntensity: 1.45,
        roughness: 0.14,
        metalness: 0.35,
      }),
    );

    // Lower Articulated Brass Truss Boom (pivots at shoulder y = 0.36, reaching toward -Z)
    this.stylusShoulderPivot.position.set(0, 0.36, 0);
    this.stylusTurretPivot.add(this.stylusShoulderPivot);

    const lowerSparGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 1.26, 0.08));
    [-0.095, 0.095].forEach((xOff) => {
      const spar = new THREE.Mesh(lowerSparGeo, brassMat);
      spar.position.set(xOff, 0.62, 0);
      spar.castShadow = true;
      this.stylusShoulderPivot.add(spar);
    });

    const lowerSpine = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.09, 1.18, 0.05)),
      this.obsidianMat,
    );
    lowerSpine.position.set(0, 0.6, 0);
    this.stylusShoulderPivot.add(lowerSpine);

    const lowerFiber = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 1.16, 10)),
      stylusOpticalMat,
    );
    lowerFiber.position.set(0, 0.6, -0.055);
    this.stylusShoulderPivot.add(lowerFiber);

    // Horological Brass Counterweight Cylinder at rear of shoulder lever
    const counterStem = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.14, 0.38, 0.09)),
      bronzeMat,
    );
    counterStem.position.set(0, -0.18, 0.02);
    this.stylusShoulderPivot.add(counterStem);

    const counterWeight = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.28, 18)),
      brassMat,
    );
    counterWeight.rotation.z = Math.PI / 2;
    counterWeight.position.set(0, -0.36, 0.04);
    counterWeight.castShadow = true;
    this.stylusShoulderPivot.add(counterWeight);

    // Machined Elbow Drum Joint
    const elbowDrum = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.28, 18)),
      brassMat,
    );
    elbowDrum.rotation.z = Math.PI / 2;
    elbowDrum.position.set(0, 1.24, 0);
    elbowDrum.castShadow = true;
    this.stylusShoulderPivot.add(elbowDrum);

    [-0.155, 0.155].forEach((xOff) => {
      const elbowJewel = new THREE.Mesh(
        this.trackGeo(new THREE.SphereGeometry(0.048, 10, 8)),
        this.rubyJewelMat,
      );
      elbowJewel.position.set(xOff, 1.24, 0);
      this.stylusShoulderPivot.add(elbowJewel);
    });

    // Upper Articulated Engraving Forearm Boom
    this.stylusElbowPivot.position.set(0, 1.24, 0);
    this.stylusShoulderPivot.add(this.stylusElbowPivot);

    const forearmBody = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.062, 0.095, 1.32, 14)),
      this.obsidianMat,
    );
    forearmBody.position.set(0, 0.66, 0);
    forearmBody.castShadow = true;
    this.stylusElbowPivot.add(forearmBody);

    const forearmRodGeo = this.trackGeo(new THREE.CylinderGeometry(0.02, 0.022, 1.28, 10));
    [-0.088, 0.088].forEach((xOff) => {
      const rod = new THREE.Mesh(forearmRodGeo, brassMat);
      rod.position.set(xOff, 0.66, 0);
      this.stylusElbowPivot.add(rod);
    });

    const forearmCollar = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.105, 0.02, 8, 20)),
      brassMat,
    );
    forearmCollar.rotation.x = Math.PI / 2;
    forearmCollar.position.set(0, 0.96, 0);
    this.stylusElbowPivot.add(forearmCollar);

    // Gimbaled Optical WAL Write-Stylus Head at Forearm Tip
    this.stylusWristPivot.position.set(0, 1.34, 0);
    this.stylusElbowPivot.add(this.stylusWristPivot);

    const gimbalOuter = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.165, 0.024, 10, 24)),
      brassMat,
    );
    gimbalOuter.rotation.x = Math.PI / 2;
    this.stylusWristPivot.add(gimbalOuter);

    const opticsBarrel = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.088, 0.068, 0.24, 16)),
      this.obsidianMat,
    );
    opticsBarrel.position.y = -0.06;
    this.stylusWristPivot.add(opticsBarrel);

    const focusHalo = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.105, 0.018, 8, 24)),
      stylusOpticalMat,
    );
    focusHalo.rotation.x = Math.PI / 2;
    focusHalo.position.y = -0.16;
    this.stylusWristPivot.add(focusHalo);

    // Luminous Emerald/Gold/Amber Optical Write-Stylus Needle
    const stylusTip = new THREE.Mesh(
      this.trackGeo(new THREE.ConeGeometry(0.056, 0.34, 14)),
      stylusOpticalMat,
    );
    stylusTip.rotation.x = Math.PI;
    stylusTip.position.y = -0.33;
    this.stylusWristPivot.add(stylusTip);

    // Luminous Optical Write-Stylus Laser Cone projecting downward onto WAL platen / trench
    const stylusBeamMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#a7f3d0',
        emissive: '#10b981',
        emissiveIntensity: 1.5,
        roughness: 0.12,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    const stylusBeamMesh = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.015, 0.095, 1.08, 10, 1, true)),
      stylusBeamMat,
    );
    stylusBeamMesh.position.y = -0.96;
    this.stylusWristPivot.add(stylusBeamMesh);

    // E. Grounded Brass Floor Conduit linking WAL-Recorder Turret -> Replay Console
    const conduitDuct = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.48, 0.08, 0.24)),
      bronzeMat,
    );
    conduitDuct.position.set(1.02, 0.04, -0.18);
    conduitDuct.rotation.y = -0.18;
    conduitDuct.receiveShadow = true;
    this.walRecorderGroup.add(conduitDuct);

    const conduitFiber = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.42, 0.025, 0.06)),
      walCollarMat,
    );
    conduitFiber.position.set(1.02, 0.088, -0.18);
    conduitFiber.rotation.y = -0.18;
    this.walRecorderGroup.add(conduitFiber);

    // F. Grounded Curved Optical Rewind Arc Ribbon linking WAL Platen Emitter -> Stage 2 -> Stage 3 DebitLedger
    const rewindCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-3.49, 1.12, 3.0),
      new THREE.Vector3(-2.98, 2.52, 1.52),
      new THREE.Vector3(-2.08, 2.74, 0.56),
      new THREE.Vector3(-1.19, 2.04, 0.0),
    ]);
    const rewindArcCoreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fef3c7',
        emissive: '#f59e0b',
        emissiveIntensity: 1.35,
        roughness: 0.16,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    const rewindArcSheathMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fde68a',
        emissive: '#f59e0b',
        emissiveIntensity: 1.0,
        roughness: 0.2,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      }),
    );
    const rewindArcCore = new THREE.Mesh(
      this.trackGeo(new THREE.TubeGeometry(rewindCurve, 24, 0.024, 6, false)),
      rewindArcCoreMat,
    );
    const rewindArcSheath = new THREE.Mesh(
      this.trackGeo(new THREE.TubeGeometry(rewindCurve, 24, 0.062, 6, false)),
      rewindArcSheathMat,
    );
    this.rootGroup.add(rewindArcCore, rewindArcSheath);

    return {
      stylusOpticalMat,
      stylusBeamMesh,
      stylusBeamMat,
      chronometerRingMat,
      walCollarMat,
      rewindArcCoreMat,
      rewindArcSheathMat,
    };
  }

  private buildPneumaticRailAndFailoverCrane(
    bronzeMat: THREE.MeshStandardMaterial,
    brassMat: THREE.MeshStandardMaterial,
    titaniumMat: THREE.MeshStandardMaterial,
  ): {
    craneLensMat: THREE.MeshStandardMaterial;
    craneBeaconMat: THREE.MeshStandardMaterial;
    craneBeamMesh: THREE.Mesh;
    craneBeamMat: THREE.MeshStandardMaterial;
  } {
    this.pneumaticGantryGroup.name = 'pneumatic-capsule-rail-and-failover-crane';
    this.pneumaticGantryGroup.userData.isHeroSubject = true;

    const railY = 2.79;
    const railZ = -0.78;
    const railSpan = 13.48;

    // A. 4 Grounded Architectural Obsidian & Brass Gantry Stanchions on rear travertine slab (z = -2.18, y = 0)
    // Stanchion tops at y = 2.98 stay 1.5+ units BELOW rear signboard sightline -> 0% signboard occlusion!
    const stanchionXs = [-6.68, -2.38, 2.38, 6.68];
    const footGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 0.18, 8));
    const postGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 2.86, 0.22));
    const bracketGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.14, 1.56));
    const strutGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.92, 0.08));

    const footInst = new THREE.InstancedMesh(footGeo, bronzeMat, stanchionXs.length);
    const postInst = new THREE.InstancedMesh(postGeo, this.obsidianMat, stanchionXs.length);
    const bracketInst = new THREE.InstancedMesh(bracketGeo, brassMat, stanchionXs.length);
    const strutInst = new THREE.InstancedMesh(strutGeo, bronzeMat, stanchionXs.length);

    stanchionXs.forEach((sx, idx) => {
      this.dummy.position.set(sx, 0.09, -2.18);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      footInst.setMatrixAt(idx, this.dummy.matrix);

      this.dummy.position.set(sx, 1.52, -2.18);
      this.dummy.updateMatrix();
      postInst.setMatrixAt(idx, this.dummy.matrix);

      this.dummy.position.set(sx, 2.94, -1.48);
      this.dummy.updateMatrix();
      bracketInst.setMatrixAt(idx, this.dummy.matrix);

      this.dummy.position.set(sx, 2.48, -1.72);
      this.dummy.rotation.set(0.68, 0, 0);
      this.dummy.updateMatrix();
      strutInst.setMatrixAt(idx, this.dummy.matrix);
    });
    footInst.instanceMatrix.needsUpdate = true;
    postInst.instanceMatrix.needsUpdate = true;
    bracketInst.instanceMatrix.needsUpdate = true;
    strutInst.instanceMatrix.needsUpdate = true;
    postInst.castShadow = true;
    footInst.receiveShadow = true;
    this.pneumaticGantryGroup.add(footInst, postInst, bracketInst, strutInst);

    // B. Twin Parallel Champagne-Brass Overhead Pneumatic Guide Rails + End Caps
    const guideRailGeo = this.trackGeo(new THREE.CylinderGeometry(0.042, 0.042, railSpan, 12));
    guideRailGeo.rotateZ(Math.PI / 2);
    const upperRail = new THREE.Mesh(guideRailGeo, brassMat);
    upperRail.position.set(0, railY + 0.15, railZ);
    const lowerRail = new THREE.Mesh(guideRailGeo, brassMat);
    lowerRail.position.set(0, railY - 0.15, railZ);
    this.pneumaticGantryGroup.add(upperRail, lowerRail);

    const endCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.18, 16));
    endCapGeo.rotateZ(Math.PI / 2);
    [-railSpan * 0.5, railSpan * 0.5].forEach((xPos) => {
      const cap = new THREE.Mesh(endCapGeo, bronzeMat);
      cap.position.set(xPos, railY, railZ);
      this.pneumaticGantryGroup.add(cap);
    });

    // Translucent Smoked-Quartz Pneumatic Tube enclosing the gliding event capsules
    const tubeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#bfe8f2',
        roughness: 0.12,
        metalness: 0.18,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      }),
    );
    const vacuumTubeGeo = this.trackGeo(
      new THREE.CylinderGeometry(0.145, 0.145, railSpan - 0.22, 12, 1, true),
    );
    vacuumTubeGeo.rotateZ(Math.PI / 2);
    const vacuumTube = new THREE.Mesh(vacuumTubeGeo, tubeMat);
    vacuumTube.position.set(0, railY, railZ);
    this.pneumaticGantryGroup.add(vacuumTube);

    // 14 Instanced Brass Pneumatic Tube Clasp Rings (1 drawCall!)
    const claspGeo = this.trackGeo(new THREE.TorusGeometry(0.162, 0.02, 8, 20));
    claspGeo.rotateY(Math.PI / 2);
    const claspInst = new THREE.InstancedMesh(claspGeo, brassMat, 14);
    for (let i = 0; i < 14; i++) {
      const x = -6.2 + (i / 13) * 12.4;
      this.dummy.position.set(x, railY, railZ);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      claspInst.setMatrixAt(i, this.dummy.matrix);
    }
    claspInst.instanceMatrix.needsUpdate = true;
    this.pneumaticGantryGroup.add(claspInst);

    // C. 3 Sleek Brass-and-Cyan Automated Event-Capsules Gliding Inside the Pneumatic Rail
    const capBodyGeo = this.trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.36, 16));
    capBodyGeo.rotateZ(Math.PI / 2);
    const capConeGeo = this.trackGeo(new THREE.CylinderGeometry(0.045, 0.102, 0.15, 14));
    capConeGeo.rotateZ(Math.PI / 2);
    const sealRingGeo = this.trackGeo(new THREE.TorusGeometry(0.106, 0.018, 8, 18));
    sealRingGeo.rotateY(Math.PI / 2);

    for (let i = 0; i < 3; i++) {
      const capGroup = new THREE.Group();
      capGroup.position.set(-4.0 + i * 4.0, railY, railZ);

      const coreMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#cffafe',
          emissive: '#06c8e8',
          emissiveIntensity: 1.55,
          roughness: 0.16,
          metalness: 0.35,
        }),
      );
      const body = new THREE.Mesh(capBodyGeo, coreMat);
      capGroup.add(body);

      const nose = new THREE.Mesh(capConeGeo, brassMat);
      nose.position.x = 0.255;
      capGroup.add(nose);

      const tail = new THREE.Mesh(capConeGeo, brassMat);
      tail.rotation.y = Math.PI;
      tail.position.x = -0.255;
      capGroup.add(tail);

      [-0.14, 0.14].forEach((xOff) => {
        const seal = new THREE.Mesh(sealRingGeo, this.obsidianMat);
        seal.position.x = xOff;
        capGroup.add(seal);
      });

      this.pneumaticGantryGroup.add(capGroup);
      this.pneumaticCapsules.push({
        group: capGroup,
        coreMat,
        phaseOffset: i / 3,
      });
    }

    // D. Articulated Self-Healing Failover Relay Crane Carriage (rides twin overhead rails -> cantilevers over Saga drums!)
    this.failoverCraneGroup.name = 'self-healing-failover-relay-crane';
    this.failoverCraneGroup.position.set(STAGE_START_X + STAGE_SPACING * 2, railY, railZ);
    this.pneumaticGantryGroup.add(this.failoverCraneGroup);

    const bogieChassis = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.84, 0.38, 0.34)),
      this.obsidianMat,
    );
    bogieChassis.castShadow = true;
    this.failoverCraneGroup.add(bogieChassis);

    const bogieTrim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.9, 0.08, 0.38)),
      brassMat,
    );
    bogieTrim.position.y = 0.16;
    this.failoverCraneGroup.add(bogieTrim);

    // 4 Grooved Brass Rail Rollers gripping upper & lower rails
    const rollerGeo = this.trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.14, 14));
    rollerGeo.rotateX(Math.PI / 2);
    [-0.32, 0.32].forEach((xOff) => {
      [-0.16, 0.16].forEach((yOff) => {
        const roller = new THREE.Mesh(rollerGeo, brassMat);
        roller.position.set(xOff, yOff, 0);
        this.failoverCraneGroup.add(roller);
      });
    });

    const craneBeaconMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        emissive: '#06c8e8',
        emissiveIntensity: 1.5,
        roughness: 0.16,
        metalness: 0.35,
      }),
    );
    const beaconDome = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 0.16, 16)),
      craneBeaconMat,
    );
    beaconDome.position.set(0, 0.28, 0);
    this.failoverCraneGroup.add(beaconDome);

    // Forward Cantilever Brass Jib extending cleanly from railZ (-0.78) to Saga drum centerline (z = 0.0 -> local +0.78)
    const jibBeam = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.22, 0.12, 0.92)),
      brassMat,
    );
    jibBeam.position.set(0, 0.12, 0.42);
    jibBeam.castShadow = true;
    this.failoverCraneGroup.add(jibBeam);

    [-0.14, 0.14].forEach((xOff) => {
      const brace = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.045, 0.055, 0.86)),
        titaniumMat,
      );
      brace.position.set(xOff, -0.02, 0.4);
      brace.rotation.x = -0.22;
      this.failoverCraneGroup.add(brace);
    });

    // Telescoping Vertical Failover Mast & 3-Prong Horological Brass Caliper Grappler (directly over active drum crown!)
    this.craneMastGroup.position.set(0, -0.14, 0.78);
    this.failoverCraneGroup.add(this.craneMastGroup);

    const mastCylinder = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.085, 0.11, 0.36, 16)),
      this.obsidianMat,
    );
    mastCylinder.position.y = 0.12;
    this.craneMastGroup.add(mastCylinder);

    const grapplerCrown = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.26, 0.032, 10, 24)),
      brassMat,
    );
    grapplerCrown.rotation.x = Math.PI / 2;
    grapplerCrown.position.y = -0.04;
    this.craneMastGroup.add(grapplerCrown);

    const craneLensMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ecfeff',
        emissive: '#06c8e8',
        emissiveIntensity: 1.55,
        roughness: 0.14,
        metalness: 0.3,
      }),
    );
    const grapplerLens = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.16, 0.026, 8, 24)),
      craneLensMat,
    );
    grapplerLens.rotation.x = Math.PI / 2;
    grapplerLens.position.y = -0.09;
    this.craneMastGroup.add(grapplerLens);

    // 3 Articulated Brass Caliper Prongs spaced 120 deg apart
    const prongGeo = this.trackGeo(new THREE.BoxGeometry(0.045, 0.24, 0.06));
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const pivot = new THREE.Group();
      pivot.position.set(Math.cos(ang) * 0.24, -0.06, Math.sin(ang) * 0.24);
      pivot.rotation.y = -ang;
      const finger = new THREE.Mesh(prongGeo, brassMat);
      finger.position.set(0.04, -0.11, 0);
      finger.rotation.z = -0.26;
      pivot.add(finger);
      this.craneMastGroup.add(pivot);
      this.craneProngPivots.push(pivot);
    }

    // Vertical Luminous Failover Relay Lock Beam descending into active Saga drum core
    const craneBeamMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#a5f3fc',
        emissive: '#06c8e8',
        emissiveIntensity: 1.45,
        roughness: 0.14,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      }),
    );
    const craneBeamMesh = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.06, 0.23, 0.92, 10, 1, true)),
      craneBeamMat,
    );
    craneBeamMesh.position.y = -0.56;
    this.craneMastGroup.add(craneBeamMesh);

    return { craneLensMat, craneBeaconMat, craneBeamMesh, craneBeamMat };
  }

  private buildEventReplayConsole(
    bronzeMat: THREE.MeshStandardMaterial,
    brassMat: THREE.MeshStandardMaterial,
    titaniumMat: THREE.MeshStandardMaterial,
  ): {
    screenMat: THREE.MeshStandardMaterial;
    holoRing: THREE.Mesh;
    holoMat: THREE.MeshStandardMaterial;
  } {
    this.consoleGroup.name = 'event-replay-console';
    this.consoleGroup.position.set(-2.32, 0.0, 3.36);
    this.consoleGroup.rotation.y = 0.1;
    this.consoleGroup.userData.isHeroSubject = true;

    const basePlinth = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.16, 0.14, 0.74)),
      bronzeMat,
    );
    basePlinth.position.y = 0.07;
    basePlinth.castShadow = true;
    basePlinth.receiveShadow = true;
    this.consoleGroup.add(basePlinth);

    const baseRim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.22, 0.04, 0.8)),
      brassMat,
    );
    baseRim.position.y = 0.02;
    this.consoleGroup.add(baseRim);

    const pedestal = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.36, 0.44, 0.84, 8)),
      bronzeMat,
    );
    pedestal.position.y = 0.56;
    pedestal.castShadow = true;
    this.consoleGroup.add(pedestal);

    const deskGroup = new THREE.Group();
    deskGroup.position.set(0, 1.02, 0.08);
    deskGroup.rotation.x = 0.28;
    this.consoleGroup.add(deskGroup);

    const deskBody = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.44, 0.1, 0.68)),
      titaniumMat,
    );
    deskBody.castShadow = true;
    deskGroup.add(deskBody);

    const deskBrassTrim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.48, 0.035, 0.72)),
      brassMat,
    );
    deskBrassTrim.position.y = -0.04;
    deskGroup.add(deskBrassTrim);

    const padGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.035, 0.18));
    CHRONICLE_ACTIVITY_PHASES.forEach((spec, i) => {
      const padMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#1e293b',
          emissive: spec.primaryColorHex,
          emissiveIntensity: 0.4,
          roughness: 0.24,
          metalness: 0.4,
        }),
      );
      this.consolePhasePadMats.push(padMat);
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(-0.46 + i * 0.305, 0.06, 0.12);
      deskGroup.add(pad);
    });

    const screenSupport = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.18, 0.44, 0.14)),
      brassMat,
    );
    screenSupport.position.set(0, 1.24, -0.2);
    this.consoleGroup.add(screenSupport);

    const screenFrameGroup = new THREE.Group();
    screenFrameGroup.position.set(0, 1.54, -0.14);
    screenFrameGroup.rotation.x = -0.22;
    this.consoleGroup.add(screenFrameGroup);

    const bezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.56, 0.84, 0.075)),
      bronzeMat,
    );
    bezel.castShadow = true;
    screenFrameGroup.add(bezel);

    const goldBezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.61, 0.88, 0.04)),
      brassMat,
    );
    goldBezel.position.z = -0.012;
    screenFrameGroup.add(goldBezel);

    const screenTex = this.registry.track(createConsoleScreenTexture());
    const screenMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: screenTex,
        emissiveMap: screenTex,
        emissive: '#ffffff',
        emissiveIntensity: 0.88,
        roughness: 0.2,
        metalness: 0.08,
      }),
    );
    const screenPlane = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(1.46, 0.74)),
      screenMat,
    );
    screenPlane.position.z = 0.042;
    screenFrameGroup.add(screenPlane);

    const holoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#22d3ee',
        emissive: '#22d3ee',
        emissiveIntensity: 1.25,
        roughness: 0.18,
        metalness: 0.4,
        transparent: true,
        opacity: 0.78,
      }),
    );
    const holoRing = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.46, 0.024, 10, 32)),
      holoMat,
    );
    holoRing.rotation.x = Math.PI / 2;
    holoRing.position.set(0, 2.08, -0.08);
    this.consoleGroup.add(holoRing);

    return { screenMat, holoRing, holoMat };
  }

  private buildCrashRecoveryWorkerPod(
    bronzeMat: THREE.MeshStandardMaterial,
    brassMat: THREE.MeshStandardMaterial,
    titaniumMat: THREE.MeshStandardMaterial,
  ): {
    coreMat: THREE.MeshStandardMaterial;
    gyroOuter: THREE.Mesh;
    gyroInner: THREE.Mesh;
    gyroMat: THREE.MeshStandardMaterial;
    scanRing: THREE.Mesh;
    scanMat: THREE.MeshStandardMaterial;
    alertRing: THREE.Mesh;
    alertMat: THREE.MeshStandardMaterial;
  } {
    this.workerPodRoot.name = 'crash-recovery-worker-pod';
    this.workerPodRoot.position.set(0.56, 0.0, 3.35);
    this.workerPodRoot.userData.isHeroSubject = true;

    const dockBase = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.92, 1.04, 0.18, 8)),
      bronzeMat,
    );
    dockBase.position.y = 0.09;
    dockBase.castShadow = true;
    dockBase.receiveShadow = true;
    this.workerPodRoot.add(dockBase);

    const dockCollar = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.84, 0.045, 12, 32)),
      brassMat,
    );
    dockCollar.rotation.x = Math.PI / 2;
    dockCollar.position.y = 0.2;
    this.workerPodRoot.add(dockCollar);

    const alertMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 1.6,
        roughness: 0.2,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      }),
    );
    const alertRing = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(1.02, 0.042, 10, 32)),
      alertMat,
    );
    alertRing.rotation.x = Math.PI / 2;
    alertRing.position.y = 0.24;
    this.workerPodRoot.add(alertRing);

    this.workerPodBody.position.set(0, 1.06, 0);
    this.workerPodRoot.add(this.workerPodBody);

    const coreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#0e1d2e',
        emissive: '#e6a82e',
        emissiveIntensity: 1.05,
        roughness: 0.22,
        metalness: 0.48,
      }),
    );
    const coreCyl = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.315, 0.315, 0.72, 22)),
      coreMat,
    );
    this.workerPodBody.add(coreCyl);

    const glassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#cfeff5',
        roughness: 0.12,
        metalness: 0.14,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
    );
    const hullSleeve = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.68, 24, 1, true)),
      glassMat,
    );
    this.workerPodBody.add(hullSleeve);

    const capGeo = this.trackGeo(new THREE.CylinderGeometry(0.32, 0.45, 0.2, 16));
    const topCap = new THREE.Mesh(capGeo, titaniumMat);
    topCap.position.y = 0.43;
    topCap.castShadow = true;
    this.workerPodBody.add(topCap);

    const botCap = new THREE.Mesh(capGeo, titaniumMat);
    botCap.position.y = -0.43;
    botCap.rotation.x = Math.PI;
    botCap.castShadow = true;
    this.workerPodBody.add(botCap);

    const ribGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 0.82, 0.085));
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const rib = new THREE.Mesh(ribGeo, brassMat);
      rib.position.set(Math.cos(ang) * 0.44, 0, Math.sin(ang) * 0.44);
      rib.rotation.y = -ang;
      this.workerPodBody.add(rib);
    }

    const gyroMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#d8b268',
        emissive: '#d8b268',
        emissiveIntensity: 0.95,
        roughness: 0.22,
        metalness: 0.78,
      }),
    );
    const gyroOuter = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.62, 0.03, 10, 32)),
      gyroMat,
    );
    this.workerPodBody.add(gyroOuter);

    const gyroInner = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.52, 0.022, 10, 28)),
      brassMat,
    );
    gyroInner.rotation.x = Math.PI / 3;
    this.workerPodBody.add(gyroInner);

    const scanMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#05445e',
        emissive: '#06c8e8',
        emissiveIntensity: 1.35,
        roughness: 0.18,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      }),
    );
    const scanRing = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.74, 0.04, 10, 36)),
      scanMat,
    );
    scanRing.rotation.x = Math.PI / 2;
    scanRing.position.y = 1.06;
    this.workerPodRoot.add(scanRing);

    return {
      coreMat,
      gyroOuter,
      gyroInner,
      gyroMat,
      scanRing,
      scanMat,
      alertRing,
      alertMat,
    };
  }

  private buildDeterministicReplayWaves(): void {
    const waveGroup = new THREE.Group();
    waveGroup.name = 'deterministic-replay-wave-rings';
    waveGroup.userData.isHeroSubject = true;

    const ringSpecs: readonly { radius: number; tube: number; offset: number }[] = [
      { radius: 1.24, tube: 0.044, offset: 0.0 },
      { radius: 1.44, tube: 0.032, offset: 0.33 },
      { radius: 1.12, tube: 0.036, offset: 0.66 },
    ];

    for (const spec of ringSpecs) {
      const mat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#09384a',
          emissive: '#06c8e8',
          emissiveIntensity: 1.18,
          roughness: 0.22,
          metalness: 0.35,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        }),
      );
      const mesh = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(spec.radius, spec.tube, 10, 36)),
        mat,
      );
      mesh.rotation.y = Math.PI / 2;
      mesh.position.set(0, 1.16, 0);
      waveGroup.add(mesh);
      this.replayWaveRings.push({
        mesh,
        mat,
        phaseOffset: spec.offset,
        baseRadius: spec.radius,
      });
    }

    this.rootGroup.add(waveGroup);
  }

  private buildIdempotencyGuardAndSeals(brassMat: THREE.MeshStandardMaterial): {
    beamCoreMat: THREE.MeshStandardMaterial;
    beamSheathMat: THREE.MeshStandardMaterial;
    sealMat: THREE.MeshStandardMaterial;
    crystalMat: THREE.MeshStandardMaterial;
    curveA: THREE.CatmullRomCurve3;
    curveB: THREE.CatmullRomCurve3;
  } {
    const guardGroup = new THREE.Group();
    guardGroup.name = 'idempotency-guard-and-vault-seals';
    guardGroup.userData.isHeroSubject = true;

    const beamCoreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#084c3e',
        emissive: '#08c474',
        emissiveIntensity: 1.18,
        roughness: 0.2,
        transparent: true,
        opacity: 0.9,
      }),
    );
    const beamSheathMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#0b6e56',
        emissive: '#08c474',
        emissiveIntensity: 0.92,
        roughness: 0.22,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    );

    // Beam A: Top Holo-Emitter above Console -> Sealed Checkpoint Core (Stage 3 DebitLedger)
    const curveA = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.32, 2.08, 3.28),
      new THREE.Vector3(-1.86, 2.72, 1.68),
      new THREE.Vector3(-1.19, 2.24, 0.0),
    ]);
    const coreA = new THREE.Mesh(
      this.trackGeo(new THREE.TubeGeometry(curveA, 36, 0.028, 8, false)),
      beamCoreMat,
    );
    const sheathA = new THREE.Mesh(
      this.trackGeo(new THREE.TubeGeometry(curveA, 36, 0.068, 10, false)),
      beamSheathMat,
    );
    guardGroup.add(coreA, sheathA);

    // Beam B: Console Right Side Output Port -> Worker Pod -> PGlite Outbox Vault
    const curveB = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.48, 1.14, 3.35),
      new THREE.Vector3(-0.48, 1.36, 3.35),
      new THREE.Vector3(0.56, 1.1, 3.35),
      new THREE.Vector3(2.06, 1.32, 3.3),
      new THREE.Vector3(3.57, 0.98, 3.25),
    ]);
    const coreB = new THREE.Mesh(
      this.trackGeo(new THREE.TubeGeometry(curveB, 42, 0.026, 8, false)),
      beamCoreMat,
    );
    const sheathB = new THREE.Mesh(
      this.trackGeo(new THREE.TubeGeometry(curveB, 42, 0.065, 10, false)),
      beamSheathMat,
    );
    guardGroup.add(coreB, sheathB);

    const sealMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#a7f3d0',
        emissive: '#10b981',
        emissiveIntensity: 1.5,
        roughness: 0.16,
        metalness: 0.45,
        transparent: true,
        opacity: 0.88,
      }),
    );
    const crystalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        emissive: '#10b981',
        emissiveIntensity: 1.65,
        roughness: 0.12,
        metalness: 0.3,
      }),
    );

    const buildSealCrown = (target: THREE.Group, radius: number, crystalSize: number) => {
      const outerHalo = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(radius, 0.036, 8, 8)),
        sealMat,
      );
      outerHalo.rotation.x = Math.PI / 2;
      target.add(outerHalo);

      const innerBrass = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(radius * 0.72, 0.022, 8, 24)),
        brassMat,
      );
      innerBrass.rotation.x = Math.PI / 2;
      target.add(innerBrass);

      const lockCrystal = new THREE.Mesh(
        this.trackGeo(new THREE.OctahedronGeometry(crystalSize, 0)),
        crystalMat,
      );
      lockCrystal.position.y = 0.14;
      target.add(lockCrystal);
    };

    this.vaultSealCoreGroup.position.set(-1.19, 2.74, 0.0);
    buildSealCrown(this.vaultSealCoreGroup, 0.82, 0.18);
    guardGroup.add(this.vaultSealCoreGroup);

    this.vaultSealPodGroup.position.set(0.56, 2.18, 3.35);
    buildSealCrown(this.vaultSealPodGroup, 0.58, 0.13);
    guardGroup.add(this.vaultSealPodGroup);

    this.vaultSealConsoleGroup.position.set(-2.32, 2.34, 3.28);
    buildSealCrown(this.vaultSealConsoleGroup, 0.42, 0.1);
    guardGroup.add(this.vaultSealConsoleGroup);

    this.rootGroup.add(guardGroup);
    return { beamCoreMat, beamSheathMat, sealMat, crystalMat, curveA, curveB };
  }

  private buildEventPacketStream(): THREE.InstancedMesh {
    const pktGeo = this.trackGeo(new THREE.OctahedronGeometry(0.115, 0));
    const pktMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fffbeb',
        emissive: '#fbbf24',
        emissiveIntensity: 1.45,
        roughness: 0.18,
        metalness: 0.35,
      }),
    );
    const inst = new THREE.InstancedMesh(pktGeo, pktMat, this.packetCount);
    inst.userData.isHeroSubject = true;
    for (let i = 0; i < this.packetCount; i++) {
      this.dummy.position.set(0, 1.3, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      inst.setMatrixAt(i, this.dummy.matrix);
      inst.setColorAt(i, this.colorGold);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    return inst;
  }

  public setPhase(phaseId: ChronicleActivityPhaseId, snapPose = false): void {
    this.currentPhaseId = phaseId;
    this.director.setPhase(phaseId, { pauseAutoCycle: true, snapPose });
  }

  public setWorkflowContext(ctx: ChronicleWorkflowVisualContext): void {
    this.workflowContext = ctx;
  }

  public setLightingPreset(preset: LightingPreset): void {
    this.lightingPreset = preset;
  }

  public getCurrentPhaseId(): ChronicleActivityPhaseId {
    return this.currentPhaseId;
  }

  public update(rawDt: number, elapsedSec: number): void {
    const dt = Math.min(0.05, Math.max(0, rawDt));
    this.director.advance(dt);
    const pose = this.director.getPose();

    const daylightBoost = this.lightingPreset === 'daylight' ? 0.85 : 1.05;
    const ws = this.workflowContext.workflowStatus;
    const isCompensating = ws === 'COMPENSATED' || ws === 'COMPENSATING';
    const isCrashMode =
      this.currentPhaseId === 'worker_crash' ||
      ws === 'CRASHED' ||
      !this.workflowContext.hashChainValid;
    const isReplayMode = this.currentPhaseId === 'event_replay';
    const isRewindArcActive = isCrashMode || isReplayMode || isCompensating;

    // Determine primary & secondary phase colors cleanly (LIFO Compensation forces warm amber!)
    if (isCompensating) {
      this.tmpColorA.copy(this.colorAmber);
      this.tmpColorB.copy(this.colorGold);
    } else if (isCrashMode) {
      this.tmpColorA.copy(this.colorCrimson);
      this.tmpColorB.copy(this.colorAmber);
    } else if (isReplayMode) {
      this.tmpColorA.copy(this.colorCyan);
      this.tmpColorB.copy(this.colorGold);
    } else if (this.currentPhaseId === 'zero_loss_ok') {
      this.tmpColorA.copy(this.colorEmerald);
      this.tmpColorB.copy(this.colorGold);
    } else {
      this.tmpColorA.copy(this.colorGold);
      this.tmpColorB.copy(this.colorEmerald);
    }

    // 1. Animate Primary Actor: Horological Brass WAL-Recorder Stylus Arm & Spinning SHA-256 Chronometer Gear
    const effectiveGearRpm = isCompensating
      ? -2.1
      : isCrashMode
        ? Math.min(-1.35, pose.chronometerGearRpm)
        : pose.chronometerGearRpm;
    this.gearAngleRad += dt * 1.45 * effectiveGearRpm;

    // Subtle horological escapement locking detent micro-step on master gear
    const escapementTick = Math.sin(elapsedSec * 9.5) * 0.018;
    this.masterGearGroup.rotation.z = -this.gearAngleRad + escapementTick;
    this.escapementGearGroup.rotation.z = this.gearAngleRad * (20 / 12) - escapementTick * 1.6;
    this.balanceWheelGroup.rotation.z =
      Math.sin(elapsedSec * (isRewindArcActive ? 13.5 : 8.2)) * 0.62;
    this.walPlatenDrum.rotation.x = this.gearAngleRad * 1.35;

    // Articulated 3-axis WAL-Recorder Stylus Arm sweeping over active event drum & reversing cleanly in rewind arcs
    const sweepRate = isCompensating ? -1.9 : pose.stylusSweepSpeed;
    this.stylusSweepClock += dt * sweepRate;
    const sweepOsc = Math.sin(this.stylusSweepClock * 1.55);

    // Negative rotation.y aims turret toward +X/-Z (Stage 2/3 & WAL platen) in iconic side-profile silhouette!
    const baseAimYaw = isCrashMode
      ? -0.92 + Math.sin(elapsedSec * 6.0) * 0.1
      : isReplayMode
        ? -0.78 + sweepOsc * 0.34
        : isCompensating
          ? -0.68 - Math.abs(sweepOsc) * 0.38
          : -0.74 + sweepOsc * 0.24;
    this.stylusTurretPivot.rotation.y = baseAimYaw;

    // Dramatic Swiss watchmaker gooseneck silhouette: lower truss leans slightly back (+0.16), elbow arches forward-down (-1.78)!
    const rewindLift = isCompensating ? 0.85 : isCrashMode ? 1.0 : pose.stylusRewindArc;
    const shoulderPitch = 0.16 - rewindLift * 0.24 + Math.cos(this.stylusSweepClock * 1.55) * 0.06;
    const elbowPitch = -1.78 + rewindLift * 0.34 + Math.sin(this.stylusSweepClock * 2.2) * 0.08;
    this.stylusShoulderPivot.rotation.x = shoulderPitch;
    this.stylusElbowPivot.rotation.x = elbowPitch;
    // Counter-pitch gimbal wrist so luminous optical write-stylus stays vertical & poised over drum/platen
    this.stylusWristPivot.rotation.x = -(shoulderPitch + elbowPitch) + 0.14;
    this.stylusWristPivot.rotation.z = Math.sin(elapsedSec * 2.8) * 0.05;

    // Optical write-stylus & chronometer ring glow emerald/gold in nominal, amber rewind on crash/compensation, cyan-gold on replay
    const stylusGlowColor = isCompensating
      ? this.colorAmber
      : isCrashMode
        ? this.colorAmber
        : isReplayMode
          ? this.colorCyan
          : this.colorEmerald;
    this.stylusOpticalMat.emissive.copy(stylusGlowColor);
    this.stylusOpticalMat.emissiveIntensity =
      (1.35 + Math.abs(Math.sin(elapsedSec * 5.2)) * 0.45) * daylightBoost;

    this.stylusBeamMat.emissive.copy(stylusGlowColor);
    this.stylusBeamMat.color.copy(stylusGlowColor);
    this.stylusBeamMat.opacity = 0.28 + Math.abs(Math.sin(elapsedSec * 4.2)) * 0.24;
    this.stylusBeamMesh.scale.set(1.0 + rewindLift * 0.22, 1.0, 1.0 + rewindLift * 0.22);

    this.chronometerRingMat.emissive.copy(this.tmpColorA);
    this.chronometerRingMat.emissiveIntensity =
      (1.05 + Math.sin(elapsedSec * 4.5) * 0.28) * daylightBoost;
    this.walCollarMat.emissive.copy(stylusGlowColor);
    this.walCollarMat.emissiveIntensity = (1.0 + rewindLift * 0.55) * daylightBoost;

    // Luminous Amber / Cyan Optical Rewind Arc sweeping WAL-Recorder -> Stage 2 -> Stage 3 DebitLedger
    const arcColor =
      isCompensating || isCrashMode
        ? this.colorAmber
        : isReplayMode
          ? this.colorCyan
          : this.colorEmerald;
    const arcStrength = isCompensating
      ? 1.0
      : isCrashMode
        ? 1.0
        : isReplayMode
          ? 0.92
          : Math.max(0.22, pose.stylusRewindArc);
    const arcPulse = 0.8 + Math.sin(elapsedSec * (isRewindArcActive ? 7.5 : 3.0)) * 0.2;
    this.rewindArcCoreMat.emissive.copy(arcColor);
    this.rewindArcCoreMat.color.copy(arcColor);
    this.rewindArcCoreMat.emissiveIntensity = (0.85 + arcStrength * 0.95) * arcPulse * daylightBoost;
    this.rewindArcCoreMat.opacity = Math.min(0.95, 0.24 + arcStrength * 0.68);
    this.rewindArcSheathMat.emissive.copy(arcColor);
    this.rewindArcSheathMat.opacity = Math.min(0.36, 0.08 + arcStrength * 0.24);

    // 2. Animate Secondary Actor: Overhead Pneumatic Event-Capsule Rail & Self-Healing Failover Relay Crane
    const railDir = isCompensating ? -1.65 : isCrashMode ? -0.35 : pose.pneumaticRailDir;
    this.capsuleTrackPhase = (this.capsuleTrackPhase + dt * 0.14 * railDir + 10.0) % 1.0;

    const capsuleGlow = isCompensating
      ? this.colorAmber
      : isCrashMode
        ? this.colorCrimson
        : isReplayMode
          ? this.colorCyan
          : this.colorCyan;
    for (let i = 0; i < this.pneumaticCapsules.length; i++) {
      const cap = this.pneumaticCapsules[i];
      const u = (this.capsuleTrackPhase + cap.phaseOffset) % 1.0;
      const xPos = -6.15 + u * 12.3;
      cap.group.position.x = xPos;
      cap.group.rotation.x = elapsedSec * (railDir >= 0 ? 1.8 : -2.4) + i * 2.1;
      cap.coreMat.emissive.copy(i === 1 && !isCompensating && !isCrashMode ? this.colorGold : capsuleGlow);
      cap.coreMat.emissiveIntensity = (1.35 + Math.sin(elapsedSec * 4.8 + i) * 0.28) * daylightBoost;
    }

    // Failover Relay Crane tracks active drum cleanly (Locks Stage 3 on SIGKILL, reverses Stage 5->1 on LIFO!)
    let targetCraneX = STAGE_START_X + 2 * STAGE_SPACING; // Default Stage 3 (-1.19)
    if (isCompensating) {
      // Smooth LIFO right-to-left unwind sweep: Stage 5 (+3.57) -> Stage 1 (-5.95)
      const lifoU = (elapsedSec * 0.34) % 1.0;
      targetCraneX = STAGE_START_X + (4.2 - lifoU * 4.2) * STAGE_SPACING;
    } else if (isCrashMode) {
      // Clamp directly over Stage 3 DebitLedger (-1.19)
      targetCraneX = STAGE_START_X + 2 * STAGE_SPACING;
    } else if (isReplayMode) {
      // Sweep deterministically Stages 1 -> 2 -> 3
      const repU = (elapsedSec * 0.45) % 1.0;
      targetCraneX = STAGE_START_X + repU * 2.2 * STAGE_SPACING;
    } else if (this.currentPhaseId === 'zero_loss_ok') {
      targetCraneX = STAGE_START_X + 2.5 * STAGE_SPACING + Math.sin(elapsedSec * 0.65) * 1.4;
    } else {
      // Nominal patrol smoothly gliding across all 6 Saga event drums
      const patrolU = (Math.sin(elapsedSec * 0.42) + 1) * 0.5;
      targetCraneX = STAGE_START_X + patrolU * 5 * STAGE_SPACING;
    }

    const craneAlpha = 1 - Math.exp(-5.5 * dt);
    this.craneX += (targetCraneX - this.craneX) * craneAlpha;
    this.failoverCraneGroup.position.x = this.craneX;

    // Telescoping mast lowers smoothly toward active drum crown without clipping (y = -0.14..-0.40)
    const engageDepth = isCompensating ? 0.92 : isCrashMode ? 1.0 : pose.craneEngageDepth;
    this.craneMastGroup.position.y = -0.14 - engageDepth * 0.24 + Math.sin(elapsedSec * 3.2) * 0.02;

    const prongFlare = 0.14 + engageDepth * 0.34 + Math.sin(elapsedSec * 5.0) * 0.05;
    for (let i = 0; i < this.craneProngPivots.length; i++) {
      this.craneProngPivots[i].rotation.z = prongFlare;
    }

    const craneGlow = isCompensating
      ? this.colorAmber
      : isCrashMode
        ? this.colorCrimson
        : isReplayMode
          ? this.colorCyan
          : this.colorEmerald;
    this.craneLensMat.emissive.copy(craneGlow);
    this.craneLensMat.emissiveIntensity = (1.35 + engageDepth * 0.55) * daylightBoost;
    this.craneBeaconMat.emissive.copy(craneGlow);
    this.craneBeaconMat.emissiveIntensity =
      (1.1 + Math.abs(Math.sin(elapsedSec * 6.0)) * 0.65) * daylightBoost;
    this.craneBeamMat.emissive.copy(craneGlow);
    this.craneBeamMat.color.copy(craneGlow);
    this.craneBeamMat.opacity = 0.2 + engageDepth * 0.32;
    this.craneBeamMesh.scale.set(1.0 + engageDepth * 0.18, 0.85 + engageDepth * 0.25, 1.0 + engageDepth * 0.18);

    // 3. Animate Illuminated Event Log & Snapshot Console
    this.consoleScreenMat.emissive.lerpColors(
      this.colorWhite,
      this.tmpColorA,
      isCrashMode ? 0.36 : 0.18,
    );
    this.consoleScreenMat.emissiveIntensity =
      (0.84 + Math.sin(elapsedSec * 3.2) * 0.1 + pose.replayWaveActive * 0.22) * daylightBoost;

    this.consoleHoloRing.rotation.z = elapsedSec * (0.9 + pose.replayWaveActive * 1.8) * (isCompensating ? -1 : 1);
    this.consoleHoloRing.position.y = 2.08 + Math.sin(elapsedSec * 2.2) * 0.05;
    this.consoleHoloMat.emissive.copy(this.tmpColorA);
    this.consoleHoloMat.color.copy(this.tmpColorA);
    this.consoleHoloMat.emissiveIntensity = (1.1 + pose.replayWaveActive * 0.7) * daylightBoost;

    for (let i = 0; i < this.consolePhasePadMats.length; i++) {
      const isCurrent = CHRONICLE_ACTIVITY_PHASES[i].id === this.currentPhaseId;
      this.consolePhasePadMats[i].emissiveIntensity = isCurrent
        ? (1.55 + Math.sin(elapsedSec * 5.0) * 0.35) * daylightBoost
        : 0.25;
    }

    // 4. Animate Crash-Recovery Worker Pod
    const effectiveFaulted = isCrashMode ? Math.max(0.85, pose.podFaulted) : pose.podFaulted;
    const hoverBob = Math.sin(elapsedSec * 2.4) * 0.08 * (1 - effectiveFaulted * 0.75);
    const faultJitter =
      effectiveFaulted > 0.1 ? Math.sin(elapsedSec * 19.0) * 0.032 * effectiveFaulted : 0;
    this.workerPodBody.position.y = 1.08 + hoverBob - effectiveFaulted * 0.14;
    this.workerPodBody.rotation.z = (isCrashMode ? Math.max(0.24, pose.podTilt) : pose.podTilt) + faultJitter;
    this.workerPodBody.rotation.x = pose.podTilt * 0.45;
    this.workerPodBody.rotation.y =
      elapsedSec * (0.45 + pose.podRestored * 0.55 - effectiveFaulted * 0.3) * (isCompensating ? -1.4 : 1);

    this.podGyroOuter.rotation.x = elapsedSec * (1.2 + pose.replayWaveActive * 1.9);
    this.podGyroOuter.rotation.y = elapsedSec * 0.9;
    this.podGyroInner.rotation.z = -elapsedSec * (1.45 + pose.replayWaveActive * 1.6);

    this.podCoreMat.emissive.copy(this.tmpColorA);
    this.podCoreMat.emissiveIntensity =
      (1.1 + Math.abs(Math.sin(elapsedSec * (3.2 + pose.podAlertPulse * 6.5))) * 0.65) *
      daylightBoost;
    this.podGyroMat.emissive.copy(this.tmpColorA);
    this.podGyroMat.emissiveIntensity = (0.85 + pose.replayWaveActive * 0.75) * daylightBoost;

    if (pose.podAlertPulse > 0.03 || isCrashMode) {
      const alertWave = (elapsedSec * 1.45) % 1.0;
      const pulseWeight = isCrashMode ? Math.max(0.85, pose.podAlertPulse) : pose.podAlertPulse;
      this.podAlertRing.visible = true;
      this.podAlertRing.scale.setScalar(0.86 + alertWave * 0.68);
      this.podAlertMat.opacity = (1.0 - alertWave) * 0.85 * pulseWeight;
      this.podAlertMat.emissiveIntensity = 1.8 * daylightBoost;
    } else {
      this.podAlertRing.visible = false;
    }

    if (pose.replayWaveActive > 0.25) {
      this.podScanRing.visible = true;
      const scanOsc = Math.sin(elapsedSec * 5.2);
      this.podScanRing.position.y = 1.06 + scanOsc * 0.56;
      const pulseScale = 0.94 + Math.cos(elapsedSec * 5.2) * 0.14;
      this.podScanRing.scale.setScalar(pulseScale);
      this.podScanMat.emissive.copy(isCompensating ? this.colorAmber : this.colorCyan);
      this.podScanMat.opacity = Math.min(0.92, pose.replayWaveActive * 0.88);
      this.podScanMat.emissiveIntensity = 1.32 * daylightBoost;
    } else {
      this.podScanRing.visible = false;
    }

    // 5. Animate Deterministic Replay Wave Rings sweeping along the 6-Stage Immutable Ledger Bridge
    const waveDir = isCompensating ? -1 : 1;
    this.waveSweepClock =
      (this.waveSweepClock + dt * (0.28 + pose.replayWaveSpeed * 0.34) * waveDir + 10.0) % 1.0;
    for (let i = 0; i < this.replayWaveRings.length; i++) {
      const ring = this.replayWaveRings[i];
      const u = (this.waveSweepClock + ring.phaseOffset) % 1.0;

      if (isCrashMode) {
        const pulse = 0.92 + Math.sin(elapsedSec * 6.5 + i * 1.2) * 0.12;
        ring.mesh.position.set(-1.19 + (i - 1) * 0.52, 1.18, 0);
        ring.mesh.scale.setScalar(pulse);
        ring.mat.emissive.copy(this.colorCrimson);
        ring.mat.opacity = 0.62;
        ring.mat.emissiveIntensity = 1.25 * daylightBoost;
      } else {
        const xPos = -6.6 + u * 13.2;
        const envelope = Math.sin(u * Math.PI);
        const swell = 0.88 + envelope * (0.24 + pose.replayWaveActive * 0.28);
        ring.mesh.position.set(xPos, 1.18, 0);
        ring.mesh.scale.setScalar(swell);
        const isSecondary = i % 2 === 1 && isReplayMode;
        ring.mat.emissive.copy(isSecondary ? this.colorGold : this.tmpColorA);
        ring.mat.opacity = envelope * (0.36 + pose.replayWaveActive * 0.58);
        ring.mat.emissiveIntensity = (0.95 + pose.replayWaveActive * 0.45) * daylightBoost;
      }
    }

    // 6. Animate Floating Idempotency Guard Beam & Snapshot Vault Seal Crowns
    const beamPulse = 0.86 + Math.sin(elapsedSec * 4.4) * 0.14;
    const beamColor = isCompensating || isCrashMode
      ? this.colorAmber
      : isReplayMode
        ? this.colorCyan
        : this.colorEmerald;
    this.guardBeamCoreMat.emissive.copy(beamColor);
    this.guardBeamCoreMat.emissiveIntensity = pose.guardBeamIntensity * 0.95 * beamPulse * daylightBoost;
    this.guardBeamCoreMat.opacity = Math.min(0.95, 0.48 + pose.guardBeamIntensity * 0.38);
    this.guardBeamSheathMat.emissive.copy(beamColor);
    this.guardBeamSheathMat.opacity = Math.min(0.42, 0.14 + pose.guardBeamIntensity * 0.2);

    const crownVisible = pose.verificationCrownScale > 0.04 && !isCrashMode;
    const crownScale = Math.max(0.01, pose.verificationCrownScale);
    const crownSpin = elapsedSec * (0.85 + pose.vaultSealIntensity * 0.45) * (isCompensating ? -1 : 1);
    const crownBob = Math.sin(elapsedSec * 2.6) * 0.06;

    this.vaultSealMat.emissive.copy(
      isCompensating ? this.colorAmber : isReplayMode ? this.colorCyan : this.colorEmerald,
    );
    this.vaultSealMat.color.copy(this.vaultSealMat.emissive);
    this.vaultSealMat.emissiveIntensity = pose.vaultSealIntensity * 1.45 * daylightBoost;
    this.vaultSealCrystalMat.emissive.copy(this.vaultSealMat.emissive);
    this.vaultSealCrystalMat.emissiveIntensity = pose.vaultSealIntensity * 1.65 * daylightBoost;

    this.vaultSealCoreGroup.visible = crownVisible;
    this.vaultSealCoreGroup.scale.setScalar(crownScale);
    this.vaultSealCoreGroup.rotation.y = crownSpin;
    this.vaultSealCoreGroup.position.y = 2.74 + crownBob;

    this.vaultSealPodGroup.visible = crownVisible;
    this.vaultSealPodGroup.scale.setScalar(crownScale);
    this.vaultSealPodGroup.rotation.y = -crownSpin * 1.15;
    this.vaultSealPodGroup.position.y = 2.18 + crownBob * 0.85;

    this.vaultSealConsoleGroup.visible = crownVisible && pose.verificationCrownScale > 0.4;
    this.vaultSealConsoleGroup.scale.setScalar(crownScale);
    this.vaultSealConsoleGroup.rotation.y = crownSpin * 1.3;
    this.vaultSealConsoleGroup.position.y = 2.34 + crownBob * 0.7;

    // 7. Animate 18 Streaming Event Packets (reverses cleanly under LIFO Compensation!)
    const pktDir = isCompensating ? -1.4 : 1.0;
    this.packetPhase = (this.packetPhase + dt * 0.22 * pose.packetSpeed * pktDir + 10.0) % 1.0;
    for (let i = 0; i < this.packetCount; i++) {
      if (i < 12) {
        const lane = i % 2 === 0 ? -0.64 : 0.64;
        const u = (this.packetPhase + i / 12) % 1.0;
        const x = -6.5 + u * 13.0;
        const y = 1.42 + Math.sin(u * Math.PI * 6 + elapsedSec * 3.0) * 0.14;
        this.dummy.position.set(x, y, lane);
      } else {
        const idx = i - 12;
        const u = (this.packetPhase * 1.35 + idx / 6) % 1.0;
        if (idx % 2 === 0) {
          this.beamCurveA.getPoint(u, this.tmpVecA);
        } else {
          this.beamCurveB.getPoint(u, this.tmpVecA);
        }
        this.dummy.position.copy(this.tmpVecA);
      }
      this.dummy.rotation.set(elapsedSec * 1.8 + i, elapsedSec * 2.2 + i * 0.7, 0);
      const pktScale = 0.82 + pose.replayWaveActive * 0.36;
      this.dummy.scale.setScalar(pktScale);
      this.dummy.updateMatrix();
      this.packetInstances.setMatrixAt(i, this.dummy.matrix);

      const col = i % 3 === 0 ? this.tmpColorB.copy(this.colorGold) : this.tmpColorA;
      this.packetInstances.setColorAt(i, col);
    }
    this.packetInstances.instanceMatrix.needsUpdate = true;
    if (this.packetInstances.instanceColor) {
      this.packetInstances.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.registry.disposeAll();
  }
}
