import * as THREE from 'three';
import {
  ChronicleActivityDirector,
  CHRONICLE_ACTIVITY_PHASES,
  type ChronicleActivityPhaseId,
} from '../engines/chronicleActivityDirector';
import { DisposableRegistry } from './proceduralPbrFoundry';
import type { LightingPreset } from './chronicleVaultScene';

export interface LivingChronicleActorsMaterials {
  bronzeMat: THREE.MeshStandardMaterial;
  brassMat: THREE.MeshStandardMaterial;
  titaniumMat: THREE.MeshStandardMaterial;
}

interface ReplayWaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  phaseOffset: number;
  baseRadius: number;
}

function createConsoleScreenTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Deep warm obsidian architectural backdrop
    ctx.fillStyle = '#0c131d';
    ctx.fillRect(0, 0, 512, 256);

    // Subtle telemetry grid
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

    // Outer chamfer-accent frame
    ctx.strokeStyle = '#d8b268';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, 496, 240);

    // Header bar
    ctx.fillStyle = '#182436';
    ctx.fillRect(10, 10, 492, 34);
    ctx.fillStyle = '#f4d078';
    ctx.font = '700 16px "Consolas", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHRONICLE // EVENT LOG & SNAPSHOT CONSOLE', 22, 27);

    ctx.fillStyle = '#34d399';
    ctx.font = '700 13px "Consolas", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('0 DUP SEAL', 488, 27);

    // SHA-256 Immutable Ledger Event Strip
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px "Consolas", monospace';
    ctx.fillText('IMMUTABLE SHA-256 CHECKPOINT RING', 22, 62);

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

    // Deterministic Replay Waveform
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 12px "Consolas", monospace';
    ctx.fillText('DETERMINISTIC REPLAY WAVE & IDEMPOTENCY GUARD', 22, 134);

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

    // Right status box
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

    // Bottom status bar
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

function createAuditTabletTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 128, 192);
    ctx.strokeStyle = '#d8b268';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 120, 184);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(14, 18, 100, 16);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(14, 48, 86, 12);
    ctx.fillRect(14, 70, 96, 12);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(14, 96, 72, 12);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(64, 146, 24, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Wave 18 Living World Ensemble for Chronicle Durable Execution Vault.
 * Strictly ZERO PointLights, ZERO per-frame allocations, 100% open smiling 3D human face,
 * and complete GPU resource disposal via DisposableRegistry.
 */
export class LivingChronicleActors {
  public readonly rootGroup = new THREE.Group();

  private readonly registry = new DisposableRegistry();
  private readonly director = new ChronicleActivityDirector('log_append', true);

  // Engineer animation rigs
  private readonly engineerGroup = new THREE.Group();
  private readonly torsoGroup = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly eyeLeftGroup = new THREE.Group();
  private readonly eyeRightGroup = new THREE.Group();
  private readonly browLeftMesh: THREE.Mesh;
  private readonly browRightMesh: THREE.Mesh;
  private readonly leftArmPivot = new THREE.Group();
  private readonly leftForearmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly rightForearmPivot = new THREE.Group();
  private readonly headsetLedMat: THREE.MeshStandardMaterial;
  private readonly chestBadgeMat: THREE.MeshStandardMaterial;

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
  private currentPhaseId: ChronicleActivityPhaseId = 'log_append';
  private lightingPreset: LightingPreset = 'atelier';

  public constructor(sharedMaterials: LivingChronicleActorsMaterials) {
    this.rootGroup.name = 'living-chronicle-actors';
    this.rootGroup.userData.isHeroSubject = true;

    const { bronzeMat, brassMat, titaniumMat } = sharedMaterials;

    // 1. Build Sculpted 3D Principal Reliability Engineer (front-left promenade)
    const eng = this.buildPrincipalEngineer(brassMat, titaniumMat);
    this.browLeftMesh = eng.browLeft;
    this.browRightMesh = eng.browRight;
    this.headsetLedMat = eng.headsetLedMat;
    this.chestBadgeMat = eng.chestBadgeMat;
    this.rootGroup.add(this.engineerGroup);

    // 2. Build Illuminated Event Log & Snapshot Console (beside Engineer)
    const con = this.buildEventReplayConsole(bronzeMat, brassMat, titaniumMat);
    this.consoleScreenMat = con.screenMat;
    this.consoleHoloRing = con.holoRing;
    this.consoleHoloMat = con.holoMat;
    this.rootGroup.add(this.consoleGroup);

    // 3. Build Crash-Recovery Worker Pod & Checkpoint Dock (front-center promenade)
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

    // 4. Build Glowing Golden-Cyan Deterministic Replay Wave Rings along 6-Stage Bridge
    this.buildDeterministicReplayWaves();

    // 5. Build Floating Idempotency Guard Beams & Snapshot Vault Seal Crowns
    const guard = this.buildIdempotencyGuardAndSeals(brassMat);
    this.guardBeamCoreMat = guard.beamCoreMat;
    this.guardBeamSheathMat = guard.beamSheathMat;
    this.vaultSealMat = guard.sealMat;
    this.vaultSealCrystalMat = guard.crystalMat;
    this.beamCurveA = guard.curveA;
    this.beamCurveB = guard.curveB;

    // 6. Build 18 Streaming Golden-Cyan Event Packets (1 InstancedMesh = 1 drawCall)
    this.packetInstances = this.buildEventPacketStream();
    this.rootGroup.add(this.packetInstances);

    // Initial pose sync so first painted frame is rich & accurate
    this.setPhase('log_append', true);
    this.update(0.016, 0.25);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    return this.registry.track(geo);
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    return this.registry.track(mat);
  }

  private buildPrincipalEngineer(
    brassMat: THREE.MeshStandardMaterial,
    titaniumMat: THREE.MeshStandardMaterial,
  ): {
    browLeft: THREE.Mesh;
    browRight: THREE.Mesh;
    headsetLedMat: THREE.MeshStandardMaterial;
    chestBadgeMat: THREE.MeshStandardMaterial;
  } {
    // Positioned on front-left honed travertine promenade, angled 3/4 toward viewer & console
    this.engineerGroup.name = 'principal-reliability-engineer';
    this.engineerGroup.position.set(-3.88, 0.0, 3.56);
    this.engineerGroup.rotation.y = 0.38;
    this.engineerGroup.userData.isHeroSubject = true;

    // Grounded architectural observation pad
    const padBase = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.68, 0.74, 0.04, 28)),
      titaniumMat,
    );
    padBase.position.y = 0.02;
    padBase.receiveShadow = true;
    this.engineerGroup.add(padBase);

    const padRim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.71, 0.02, 10, 32)),
      brassMat,
    );
    padRim.rotation.x = Math.PI / 2;
    padRim.position.y = 0.042;
    this.engineerGroup.add(padRim);

    // Materials for tailored navy-gold SRE uniform & warm expressive skin
    const skinMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f5caa5',
        emissive: '#3b2112',
        emissiveIntensity: 0.16,
        roughness: 0.54,
        metalness: 0.02,
      }),
    );
    const jacketMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1b2d4a',
        roughness: 0.52,
        metalness: 0.16,
      }),
    );
    const trousersMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#162033',
        roughness: 0.64,
        metalness: 0.08,
      }),
    );
    const shirtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f2eadc',
        emissive: '#2e271f',
        emissiveIntensity: 0.08,
        roughness: 0.62,
        metalness: 0.02,
      }),
    );
    const bootMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1a1d24',
        roughness: 0.42,
        metalness: 0.25,
      }),
    );
    const hairMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#251710',
        roughness: 0.46,
        metalness: 0.08,
      }),
    );
    const scleraMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        emissive: '#e2e8f0',
        emissiveIntensity: 0.22,
        roughness: 0.15,
        metalness: 0.0,
      }),
    );
    const irisMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#182b44',
        roughness: 0.18,
        metalness: 0.1,
      }),
    );
    const pupilMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#06080d' }));
    const catchlightMat = this.trackMat(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    const lipMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#c9655b',
        emissive: '#4d1b16',
        emissiveIntensity: 0.12,
        roughness: 0.44,
      }),
    );
    const blushMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#ef9282',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );

    // Boots + Legs grounded at y = 0.04 (top of observation pad)
    const bootGeo = this.trackGeo(new THREE.BoxGeometry(0.145, 0.11, 0.26));
    const legGeo = this.trackGeo(new THREE.CylinderGeometry(0.086, 0.072, 0.78, 16));
    const bootTrimGeo = this.trackGeo(new THREE.BoxGeometry(0.15, 0.025, 0.265));
    [-0.135, 0.135].forEach((xOff) => {
      const boot = new THREE.Mesh(bootGeo, bootMat);
      boot.position.set(xOff, 0.095, 0.04);
      boot.castShadow = true;
      this.engineerGroup.add(boot);

      const trim = new THREE.Mesh(bootTrimGeo, brassMat);
      trim.position.set(xOff, 0.055, 0.04);
      this.engineerGroup.add(trim);

      const leg = new THREE.Mesh(legGeo, trousersMat);
      leg.position.set(xOff, 0.54, 0);
      leg.castShadow = true;
      this.engineerGroup.add(leg);
    });

    // Pelvis + Utility Belt with Gold Buckle
    const pelvis = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.205, 0.215, 0.16, 20)),
      trousersMat,
    );
    pelvis.position.y = 0.96;
    pelvis.scale.set(1.08, 1, 0.76);
    pelvis.castShadow = true;
    this.engineerGroup.add(pelvis);

    const belt = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.214, 0.214, 0.06, 20)),
      bootMat,
    );
    belt.position.y = 1.03;
    belt.scale.set(1.08, 1, 0.77);
    this.engineerGroup.add(belt);

    const buckle = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.095, 0.068, 0.04)),
      brassMat,
    );
    buckle.position.set(0, 1.03, 0.162);
    this.engineerGroup.add(buckle);

    // Animated Torso Group (subtle breathing + posture lean)
    this.torsoGroup.position.set(0, 1.04, 0);
    this.engineerGroup.add(this.torsoGroup);

    // Sculpted Navy Reliability Engineering Jacket (balanced athletic-heroic shoulder silhouette)
    const jacketTorso = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.295, 0.215, 0.63, 22)),
      jacketMat,
    );
    jacketTorso.position.y = 0.315;
    jacketTorso.scale.set(1.08, 1, 0.72);
    jacketTorso.castShadow = true;
    this.torsoGroup.add(jacketTorso);

    // Sculpted Shoulder Deltoid Caps for crisp tailored jacket silhouette
    const shoulderCapGeo = this.trackGeo(new THREE.SphereGeometry(0.115, 14, 12));
    [-0.29, 0.29].forEach((xOff) => {
      const cap = new THREE.Mesh(shoulderCapGeo, jacketMat);
      cap.position.set(xOff, 0.56, 0);
      cap.scale.set(1.05, 0.88, 0.92);
      this.torsoGroup.add(cap);
    });

    // Crisp Ivory Inner Shirt V-Collar
    const innerShirt = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.115, 0.088, 0.24, 14)),
      shirtMat,
    );
    innerShirt.position.set(0, 0.51, 0.125);
    innerShirt.scale.set(1.15, 1, 0.52);
    this.torsoGroup.add(innerShirt);

    // Champagne-Gold Jacket Lapels & Shoulder Epaulettes
    const lapelGeo = this.trackGeo(new THREE.BoxGeometry(0.058, 0.33, 0.032));
    [-1, 1].forEach((side) => {
      const lapel = new THREE.Mesh(lapelGeo, brassMat);
      lapel.position.set(side * 0.115, 0.45, 0.168);
      lapel.rotation.z = side * 0.22;
      this.torsoGroup.add(lapel);

      const epaulette = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.15, 0.036, 0.115)),
        brassMat,
      );
      epaulette.position.set(side * 0.265, 0.635, 0);
      epaulette.rotation.z = -side * 0.14;
      this.torsoGroup.add(epaulette);
    });

    // Gold Vertical Center Piping + Glowing SRE Telemetry Chest Badge
    const zipperTrim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.024, 0.34, 0.022)),
      brassMat,
    );
    zipperTrim.position.set(0, 0.19, 0.174);
    this.torsoGroup.add(zipperTrim);

    const chestBadgeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#d8b268',
        emissive: '#10b981',
        emissiveIntensity: 0.95,
        roughness: 0.24,
        metalness: 0.7,
      }),
    );
    const chestBadge = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.09, 0.05, 0.024)),
      chestBadgeMat,
    );
    chestBadge.position.set(-0.14, 0.44, 0.184);
    this.torsoGroup.add(chestBadge);

    // Sculpted Neck
    const neck = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.072, 0.086, 0.14, 16)),
      skinMat,
    );
    neck.position.y = 0.68;
    this.torsoGroup.add(neck);

    // Expressive 3D Head & Open Bright Smiling Face (pivot at top of neck)
    this.headGroup.position.set(0, 0.74, 0);
    this.torsoGroup.add(this.headGroup);

    const headMesh = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.208, 24, 18)),
      skinMat,
    );
    headMesh.position.y = 0.21;
    headMesh.scale.set(0.95, 1.07, 0.96);
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    // Subtle Side Ears
    const earGeo = this.trackGeo(new THREE.SphereGeometry(0.04, 12, 10));
    [-0.194, 0.194].forEach((xOff) => {
      const ear = new THREE.Mesh(earGeo, skinMat);
      ear.position.set(xOff, 0.205, -0.02);
      ear.scale.set(0.55, 1.05, 0.72);
      this.headGroup.add(ear);
    });

    // CRITICAL FACE CRAFT: Back-tilted Lush Hair Crown (thetaLength <= 0.48 * PI, rotation.x = -0.44, z = -0.05)
    // Gives a full stylish silhouette from elevated 3/4 view while keeping forehead, brows, eyes, nose & smile 100% open!
    const hairCap = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.228, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.48)),
      hairMat,
    );
    hairCap.position.set(0, 0.242, -0.048);
    hairCap.rotation.x = -0.44;
    hairCap.scale.set(1.01, 1.05, 1.04);
    hairCap.castShadow = true;
    this.headGroup.add(hairCap);

    // Sculpted Upper-Temple Side-Swept Waves (strictly above y = 0.34, framing upper forehead cleanly)
    const templeWaveGeo = this.trackGeo(new THREE.SphereGeometry(0.072, 12, 10));
    [-1, 1].forEach((side) => {
      const upperSweep = new THREE.Mesh(templeWaveGeo, hairMat);
      upperSweep.position.set(side * 0.125, 0.362, 0.088);
      upperSweep.scale.set(1.18, 0.56, 0.82);
      upperSweep.rotation.z = -side * 0.34;
      this.headGroup.add(upperSweep);

      const sideLock = new THREE.Mesh(templeWaveGeo, hairMat);
      sideLock.position.set(side * 0.188, 0.245, -0.048);
      sideLock.scale.set(0.55, 1.42, 0.95);
      this.headGroup.add(sideLock);
    });

    // Rear sculpted hair volume & neat back chignon (strictly behind z = -0.09)
    const hairBack = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.182, 16, 12)),
      hairMat,
    );
    hairBack.position.set(0, 0.205, -0.122);
    hairBack.scale.set(1.05, 1.02, 0.78);
    this.headGroup.add(hairBack);

    const hairBun = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.096, 14, 12)),
      hairMat,
    );
    hairBun.position.set(0, 0.17, -0.232);
    hairBun.scale.set(1.08, 0.92, 0.85);
    this.headGroup.add(hairBun);

    // Expressive 3D Eyes (White Sclera + Dark Iris + Pupil + Bright White Catchlight)
    const scleraGeo = this.trackGeo(new THREE.SphereGeometry(0.035, 14, 12));
    const irisGeo = this.trackGeo(new THREE.SphereGeometry(0.021, 12, 10));
    const pupilGeo = this.trackGeo(new THREE.SphereGeometry(0.0115, 10, 8));
    const catchGeo = this.trackGeo(new THREE.SphereGeometry(0.0075, 8, 8));

    const buildEye = (targetGroup: THREE.Group, xPos: number) => {
      targetGroup.position.set(xPos, 0.232, 0.18);
      targetGroup.rotation.y = xPos > 0 ? 0.12 : -0.12;
      const sclera = new THREE.Mesh(scleraGeo, scleraMat);
      sclera.scale.set(1.06, 1.0, 0.72);
      targetGroup.add(sclera);

      const iris = new THREE.Mesh(irisGeo, irisMat);
      iris.position.set(0, 0, 0.018);
      iris.scale.set(1.0, 1.0, 0.58);
      targetGroup.add(iris);

      const pupil = new THREE.Mesh(pupilGeo, pupilMat);
      pupil.position.set(0, 0, 0.027);
      targetGroup.add(pupil);

      const catchlight = new THREE.Mesh(catchGeo, catchlightMat);
      catchlight.position.set(0.0085, 0.0095, 0.033);
      targetGroup.add(catchlight);
      this.headGroup.add(targetGroup);
    };
    buildEye(this.eyeLeftGroup, 0.072);
    buildEye(this.eyeRightGroup, -0.072);

    // Arched Expressive Eyebrows
    const browGeo = this.trackGeo(new THREE.TorusGeometry(0.036, 0.0088, 8, 12, Math.PI * 0.68));
    const browLeft = new THREE.Mesh(browGeo, hairMat);
    browLeft.position.set(0.072, 0.266, 0.178);
    browLeft.rotation.set(0, 0.28, 0.42);
    this.headGroup.add(browLeft);

    const browRight = new THREE.Mesh(browGeo, hairMat);
    browRight.position.set(-0.072, 0.266, 0.178);
    browRight.rotation.set(0, -0.28, 0.56);
    this.headGroup.add(browRight);

    // Sculpted Nose + Subtle Warm Cheeks + Smiling Mouth
    const nose = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.021, 12, 10)),
      skinMat,
    );
    nose.position.set(0, 0.188, 0.205);
    nose.scale.set(0.84, 1.12, 0.92);
    this.headGroup.add(nose);

    const blushGeo = this.trackGeo(new THREE.CircleGeometry(0.026, 12));
    [-0.108, 0.108].forEach((xOff) => {
      const cheek = new THREE.Mesh(blushGeo, blushMat);
      cheek.position.set(xOff, 0.175, 0.174);
      cheek.rotation.y = xOff > 0 ? 0.48 : -0.48;
      this.headGroup.add(cheek);
    });

    const smile = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.045, 0.01, 8, 16, Math.PI * 0.72)),
      lipMat,
    );
    smile.position.set(0, 0.142, 0.186);
    smile.rotation.set(0.16, 0, Math.PI * 1.14);
    this.headGroup.add(smile);

    // Tactical SRE Headset (Band + Dual Earcups + Status LED + Clean Lower-Jaw Boom Mic)
    const headsetBand = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.236, 0.014, 10, 24, Math.PI)),
      titaniumMat,
    );
    headsetBand.position.set(0, 0.238, -0.02);
    headsetBand.rotation.x = -0.18;
    this.headGroup.add(headsetBand);

    const headsetLedMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#0b2538',
        emissive: '#06c8e8',
        emissiveIntensity: 1.15,
        roughness: 0.2,
        metalness: 0.45,
      }),
    );

    const cupGeo = this.trackGeo(new THREE.CylinderGeometry(0.054, 0.054, 0.042, 16));
    cupGeo.rotateZ(Math.PI / 2);
    const cupLedGeo = this.trackGeo(new THREE.TorusGeometry(0.04, 0.008, 8, 16));
    cupLedGeo.rotateY(Math.PI / 2);
    [-1, 1].forEach((side) => {
      const cup = new THREE.Mesh(cupGeo, titaniumMat);
      cup.position.set(side * 0.22, 0.208, -0.02);
      this.headGroup.add(cup);

      const led = new THREE.Mesh(cupLedGeo, headsetLedMat);
      led.position.set(side * 0.244, 0.208, -0.02);
      this.headGroup.add(led);
    });

    const micCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.222, 0.188, -0.01),
      new THREE.Vector3(0.204, 0.125, 0.108),
      new THREE.Vector3(0.082, 0.104, 0.208),
    ]);
    const micBoom = new THREE.Mesh(
      this.trackGeo(new THREE.TubeGeometry(micCurve, 14, 0.007, 6, false)),
      titaniumMat,
    );
    this.headGroup.add(micBoom);

    const micTip = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.015, 10, 8)),
      headsetLedMat,
    );
    micTip.position.set(0.082, 0.104, 0.208);
    this.headGroup.add(micTip);

    // Articulated Left Arm (+X local -> reaches toward Illuminated Event-Replay Console!)
    const upperArmGeo = this.trackGeo(new THREE.CylinderGeometry(0.072, 0.06, 0.34, 14));
    const forearmGeo = this.trackGeo(new THREE.CylinderGeometry(0.058, 0.048, 0.3, 14));
    const cuffGeo = this.trackGeo(new THREE.CylinderGeometry(0.054, 0.054, 0.042, 14));
    const handGeo = this.trackGeo(new THREE.SphereGeometry(0.054, 12, 10));

    this.leftArmPivot.position.set(0.35, 0.56, 0.0);
    this.torsoGroup.add(this.leftArmPivot);

    const lUpper = new THREE.Mesh(upperArmGeo, jacketMat);
    lUpper.position.y = -0.15;
    lUpper.castShadow = true;
    this.leftArmPivot.add(lUpper);

    this.leftForearmPivot.position.set(0, -0.32, 0);
    this.leftArmPivot.add(this.leftForearmPivot);

    const lFore = new THREE.Mesh(forearmGeo, jacketMat);
    lFore.position.y = -0.14;
    this.leftForearmPivot.add(lFore);

    const lCuff = new THREE.Mesh(cuffGeo, brassMat);
    lCuff.position.y = -0.27;
    this.leftForearmPivot.add(lCuff);

    const lHand = new THREE.Mesh(handGeo, skinMat);
    lHand.position.y = -0.32;
    lHand.scale.set(0.9, 1.05, 0.72);
    this.leftForearmPivot.add(lHand);

    // Articulated Right Arm (-X local -> holds illuminated Chronicle Audit Tablet & verification check gesture)
    this.rightArmPivot.position.set(-0.35, 0.56, 0.0);
    this.torsoGroup.add(this.rightArmPivot);

    const rUpper = new THREE.Mesh(upperArmGeo, jacketMat);
    rUpper.position.y = -0.15;
    rUpper.castShadow = true;
    this.rightArmPivot.add(rUpper);

    this.rightForearmPivot.position.set(0, -0.32, 0);
    this.rightArmPivot.add(this.rightForearmPivot);

    const rFore = new THREE.Mesh(forearmGeo, jacketMat);
    rFore.position.y = -0.14;
    this.rightForearmPivot.add(rFore);

    const rCuff = new THREE.Mesh(cuffGeo, brassMat);
    rCuff.position.y = -0.27;
    this.rightForearmPivot.add(rCuff);

    const rHand = new THREE.Mesh(handGeo, skinMat);
    rHand.position.y = -0.32;
    rHand.scale.set(0.9, 1.05, 0.72);
    this.rightForearmPivot.add(rHand);

    // Slim Illuminated Audit Tablet held in Right Hand
    const tabletTex = this.registry.track(createAuditTabletTexture());
    const tabletScreenMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tabletTex,
        emissiveMap: tabletTex,
        emissive: '#ffffff',
        emissiveIntensity: 0.75,
        roughness: 0.22,
        metalness: 0.1,
      }),
    );
    const tabletFrame = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.24, 0.34, 0.024)),
      titaniumMat,
    );
    tabletFrame.position.set(0.06, -0.36, 0.14);
    tabletFrame.rotation.set(-0.68, 0.24, -0.12);
    this.rightForearmPivot.add(tabletFrame);

    const tabletFace = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(0.21, 0.3)),
      tabletScreenMat,
    );
    tabletFace.position.set(0, 0, 0.014);
    tabletFrame.add(tabletFace);

    return { browLeft, browRight, headsetLedMat, chestBadgeMat };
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
    this.consoleGroup.position.set(-2.46, 0.0, 3.36);
    this.consoleGroup.rotation.y = 0.12;
    this.consoleGroup.userData.isHeroSubject = true;

    // Grounded architectural bronze base plinth + tapered pedestal column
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

    // Ergonomic Sloped Command Desk with 4 Illuminated Phase Keys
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

    // 4 Illuminated Physical Phase Keys (Gold / Crimson / Cyan / Emerald)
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

    // Panoramic Illuminated Event Log & Snapshot Display Frame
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

    // Floating Holographic Snapshot Halo above Console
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

    // Grounded Octagonal Checkpoint Dock Pedestal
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

    // Expanding Crimson Alert Ring around Dock Base (blazes in Worker Crash phase)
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

    // Floating Articulated Worker Pod Capsule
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

    // Translucent Quartz Containment Hull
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

    // Beveled Titanium Top & Bottom Pod Caps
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

    // 4 Brass Stabilizer Ribs around Pod Capsule
    const ribGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 0.82, 0.085));
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const rib = new THREE.Mesh(ribGeo, brassMat);
      rib.position.set(Math.cos(ang) * 0.44, 0, Math.sin(ang) * 0.44);
      rib.rotation.y = -ang;
      this.workerPodBody.add(rib);
    }

    // Dual Rotating Containment Gyro Rings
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

    // Blazing Cyan-Gold Vertical Resurrection Scan Ring (sweeps up/down during Event Replay)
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
      new THREE.Vector3(-2.46, 2.08, 3.28),
      new THREE.Vector3(-1.98, 2.74, 1.72),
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

    // Beam B: Console Right Side Output Port (clear of screen bezel!) -> Worker Pod -> PGlite Outbox Vault
    const curveB = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.62, 1.14, 3.35),
      new THREE.Vector3(-0.56, 1.36, 3.35),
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

    // Sculpted Snapshot Vault Seal Crowns (Stage 3 Core + Worker Pod + Console)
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

    // Main Vault Seal above Stage 3 (DebitLedger)
    this.vaultSealCoreGroup.position.set(-1.19, 2.74, 0.0);
    buildSealCrown(this.vaultSealCoreGroup, 0.82, 0.18);
    guardGroup.add(this.vaultSealCoreGroup);

    // Verification Crown above Crash-Recovery Worker Pod
    this.vaultSealPodGroup.position.set(0.56, 2.18, 3.35);
    buildSealCrown(this.vaultSealPodGroup, 0.58, 0.13);
    guardGroup.add(this.vaultSealPodGroup);

    // Verification Crown above Console
    this.vaultSealConsoleGroup.position.set(-2.46, 2.34, 3.28);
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

    // 1. Animate 3D Principal Reliability Engineer (breathing, blinking, head glance, console typing & verification check)
    const breathe = Math.sin(elapsedSec * 2.15) * 0.016;
    this.torsoGroup.position.y = 1.04 + breathe;
    this.torsoGroup.rotation.x = 0.04 * pose.engineerConsoleReach;

    // Head warm expressive nod + glance between viewer, console, and vault
    const alertShake = pose.podAlertPulse > 0.35 ? Math.sin(elapsedSec * 5.2) * 0.06 * pose.podAlertPulse : 0;
    this.headGroup.rotation.y =
      Math.sin(elapsedSec * 0.72) * 0.16 + pose.engineerConsoleReach * 0.14 + alertShake;
    this.headGroup.rotation.x =
      -0.04 + Math.sin(elapsedSec * 1.45) * 0.035 + pose.engineerConsoleReach * 0.06 - pose.engineerCelebrate * 0.08;
    this.headGroup.rotation.z = Math.sin(elapsedSec * 0.9) * 0.035;

    // Smooth periodic blink (~every 3.7s)
    const blinkCycle = elapsedSec % 3.7;
    const blinkScaleY =
      blinkCycle > 3.52 ? Math.max(0.12, Math.abs((blinkCycle - 3.61) / 0.09)) : 1.0;
    this.eyeLeftGroup.scale.y = blinkScaleY;
    this.eyeRightGroup.scale.y = blinkScaleY;

    // Eyebrows lift slightly with alertness or celebration
    const browLift = pose.engineerAlertness * 0.012 + pose.engineerCelebrate * 0.008;
    this.browLeftMesh.position.y = 0.266 + browLift;
    this.browRightMesh.position.y = 0.266 + browLift;

    // Left Arm (+X local) reaches comfortably toward Illuminated Event-Replay Console
    const typingOsc = Math.sin(elapsedSec * (4.2 + pose.engineerConsoleReach * 4.5)) * 0.075;
    this.leftArmPivot.rotation.x = -0.58 - pose.engineerConsoleReach * 0.42 + typingOsc;
    this.leftArmPivot.rotation.z = 0.38 + pose.engineerConsoleReach * 0.26;
    this.leftForearmPivot.rotation.x = -0.52 - pose.engineerConsoleReach * 0.25 + typingOsc * 0.7;

    // Right Arm (-X local) holds Chronicle Audit Tablet & lifts in confident verification gesture during Zero-Loss OK
    const celebLift = pose.engineerCelebrate;
    this.rightArmPivot.rotation.x =
      -0.38 - celebLift * 0.62 + Math.sin(elapsedSec * 1.6) * 0.05;
    this.rightArmPivot.rotation.z = -0.14 - celebLift * 0.18;
    this.rightForearmPivot.rotation.x = -0.64 - celebLift * 0.28;

    // Determine primary & secondary phase colors smoothly
    if (this.currentPhaseId === 'worker_crash') {
      this.tmpColorA.copy(this.colorCrimson);
      this.tmpColorB.copy(this.colorAmber);
    } else if (this.currentPhaseId === 'event_replay') {
      this.tmpColorA.copy(this.colorCyan);
      this.tmpColorB.copy(this.colorGold);
    } else if (this.currentPhaseId === 'zero_loss_ok') {
      this.tmpColorA.copy(this.colorEmerald);
      this.tmpColorB.copy(this.colorGold);
    } else {
      this.tmpColorA.copy(this.colorGold);
      this.tmpColorB.copy(this.colorCyan);
    }

    // Engineer headset LED + chest SRE badge react to active phase
    this.headsetLedMat.emissive.copy(this.tmpColorA);
    this.headsetLedMat.emissiveIntensity = (1.15 + Math.sin(elapsedSec * 5.0) * 0.35) * daylightBoost;
    this.chestBadgeMat.emissive.copy(this.tmpColorA);
    this.chestBadgeMat.emissiveIntensity = (0.9 + Math.sin(elapsedSec * 3.5) * 0.25) * daylightBoost;

    // 2. Animate Illuminated Event Log & Snapshot Console
    this.consoleScreenMat.emissive.lerpColors(
      this.colorWhite,
      this.tmpColorA,
      this.currentPhaseId === 'worker_crash' ? 0.36 : 0.18,
    );
    this.consoleScreenMat.emissiveIntensity =
      (0.84 + Math.sin(elapsedSec * 3.2) * 0.1 + pose.replayWaveActive * 0.22) * daylightBoost;

    this.consoleHoloRing.rotation.z = elapsedSec * (0.9 + pose.replayWaveActive * 1.8);
    this.consoleHoloRing.position.y = 2.08 + Math.sin(elapsedSec * 2.2) * 0.05;
    this.consoleHoloMat.emissive.copy(this.tmpColorA);
    this.consoleHoloMat.color.copy(this.tmpColorA);
    this.consoleHoloMat.emissiveIntensity = (1.1 + pose.replayWaveActive * 0.7) * daylightBoost;

    // Highlight active console phase key pad
    for (let i = 0; i < this.consolePhasePadMats.length; i++) {
      const isCurrent = CHRONICLE_ACTIVITY_PHASES[i].id === this.currentPhaseId;
      this.consolePhasePadMats[i].emissiveIntensity = isCurrent
        ? (1.55 + Math.sin(elapsedSec * 5.0) * 0.35) * daylightBoost
        : 0.25;
    }

    // 3. Animate Crash-Recovery Worker Pod (Nominal -> Faulted Crimson Tilt -> Cyan Scan -> Restored Emerald)
    const hoverBob = Math.sin(elapsedSec * 2.4) * 0.08 * (1 - pose.podFaulted * 0.75);
    const faultJitter =
      pose.podFaulted > 0.1 ? Math.sin(elapsedSec * 19.0) * 0.032 * pose.podFaulted : 0;
    this.workerPodBody.position.y = 1.08 + hoverBob - pose.podFaulted * 0.14;
    this.workerPodBody.rotation.z = pose.podTilt + faultJitter;
    this.workerPodBody.rotation.x = pose.podTilt * 0.45;
    this.workerPodBody.rotation.y = elapsedSec * (0.45 + pose.podRestored * 0.55 - pose.podFaulted * 0.3);

    this.podGyroOuter.rotation.x = elapsedSec * (1.2 + pose.replayWaveActive * 1.9);
    this.podGyroOuter.rotation.y = elapsedSec * 0.9;
    this.podGyroInner.rotation.z = -elapsedSec * (1.45 + pose.replayWaveActive * 1.6);

    this.podCoreMat.emissive.copy(this.tmpColorA);
    this.podCoreMat.emissiveIntensity =
      (1.1 + Math.abs(Math.sin(elapsedSec * (3.2 + pose.podAlertPulse * 6.5))) * 0.65) *
      daylightBoost;
    this.podGyroMat.emissive.copy(this.tmpColorA);
    this.podGyroMat.emissiveIntensity = (0.85 + pose.replayWaveActive * 0.75) * daylightBoost;

    // Crimson Alert Ring pulses outward in Worker Crash phase
    if (pose.podAlertPulse > 0.03) {
      const alertWave = (elapsedSec * 1.45) % 1.0;
      this.podAlertRing.visible = true;
      this.podAlertRing.scale.setScalar(0.86 + alertWave * 0.68);
      this.podAlertMat.opacity = (1.0 - alertWave) * 0.85 * pose.podAlertPulse;
      this.podAlertMat.emissiveIntensity = 1.8 * daylightBoost;
    } else {
      this.podAlertRing.visible = false;
    }

    // Blazing Cyan-Gold Resurrection Scan Ring sweeps up & down over Worker Pod during Event Replay
    if (pose.replayWaveActive > 0.25) {
      this.podScanRing.visible = true;
      const scanOsc = Math.sin(elapsedSec * 5.2);
      this.podScanRing.position.y = 1.06 + scanOsc * 0.56;
      const pulseScale = 0.94 + Math.cos(elapsedSec * 5.2) * 0.14;
      this.podScanRing.scale.setScalar(pulseScale);
      this.podScanMat.emissive.copy(this.colorCyan);
      this.podScanMat.opacity = Math.min(0.92, pose.replayWaveActive * 0.88);
      this.podScanMat.emissiveIntensity = 1.32 * daylightBoost;
    } else {
      this.podScanRing.visible = false;
    }

    // 4. Animate Deterministic Replay Wave Rings sweeping along the 6-Stage Immutable Ledger Bridge
    this.waveSweepClock = (this.waveSweepClock + dt * (0.28 + pose.replayWaveSpeed * 0.34)) % 1.0;
    for (let i = 0; i < this.replayWaveRings.length; i++) {
      const ring = this.replayWaveRings[i];
      const u = (this.waveSweepClock + ring.phaseOffset) % 1.0;

      if (this.currentPhaseId === 'worker_crash') {
        // Rings clamp & flash crimson around Stage 3 (DebitLedger, x = -1.19)
        const pulse = 0.92 + Math.sin(elapsedSec * 6.5 + i * 1.2) * 0.12;
        ring.mesh.position.set(-1.19 + (i - 1) * 0.52, 1.18, 0);
        ring.mesh.scale.setScalar(pulse);
        ring.mat.emissive.copy(this.colorCrimson);
        ring.mat.opacity = 0.62;
        ring.mat.emissiveIntensity = 1.25 * daylightBoost;
      } else {
        // Sweep cleanly left -> right across all 6 ledger stages (-6.6 -> +6.6)
        const xPos = -6.6 + u * 13.2;
        const envelope = Math.sin(u * Math.PI);
        const swell = 0.88 + envelope * (0.24 + pose.replayWaveActive * 0.28);
        ring.mesh.position.set(xPos, 1.18, 0);
        ring.mesh.scale.setScalar(swell);
        // Alternate rich electric cyan and golden rings during Event Replay
        const isSecondary = i % 2 === 1 && this.currentPhaseId === 'event_replay';
        ring.mat.emissive.copy(isSecondary ? this.colorGold : this.tmpColorA);
        ring.mat.opacity = envelope * (0.36 + pose.replayWaveActive * 0.58);
        ring.mat.emissiveIntensity = (0.95 + pose.replayWaveActive * 0.45) * daylightBoost;
      }
    }

    // 5. Animate Floating Idempotency Guard Beam & Snapshot Vault Seal Crowns
    const beamPulse = 0.86 + Math.sin(elapsedSec * 4.4) * 0.14;
    const beamColor =
      this.currentPhaseId === 'worker_crash'
        ? this.colorAmber
        : this.currentPhaseId === 'event_replay'
          ? this.colorCyan
          : this.colorEmerald;
    this.guardBeamCoreMat.emissive.copy(beamColor);
    this.guardBeamCoreMat.emissiveIntensity = pose.guardBeamIntensity * 0.95 * beamPulse * daylightBoost;
    this.guardBeamCoreMat.opacity = Math.min(0.95, 0.48 + pose.guardBeamIntensity * 0.38);
    this.guardBeamSheathMat.emissive.copy(beamColor);
    this.guardBeamSheathMat.opacity = Math.min(0.42, 0.14 + pose.guardBeamIntensity * 0.2);

    const crownVisible = pose.verificationCrownScale > 0.04;
    const crownScale = Math.max(0.01, pose.verificationCrownScale);
    const crownSpin = elapsedSec * (0.85 + pose.vaultSealIntensity * 0.45);
    const crownBob = Math.sin(elapsedSec * 2.6) * 0.06;

    this.vaultSealMat.emissive.copy(
      this.currentPhaseId === 'event_replay' ? this.colorCyan : this.colorEmerald,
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

    // 6. Animate 18 Streaming Event Packets (12 along 6-Stage Ledger + 6 along Idempotency Guard Beams)
    this.packetPhase = (this.packetPhase + dt * 0.22 * pose.packetSpeed) % 1.0;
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

      // Tint alternating packets between primary & secondary phase colors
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
