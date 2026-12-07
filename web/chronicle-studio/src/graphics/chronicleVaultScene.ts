import * as THREE from 'three';
import { SAGA_STEPS, type StepVisualState, type WorkflowStatus } from '../engines/chronicleEngine';
import type { ChronicleActivityPhaseId } from '../engines/chronicleActivityDirector';
import type { ChronicleCameraPose } from '../engines/chronicleGuidedTour';
import {
  AtelierSoftboxPMREM,
  ClinicalDaylightPMREM,
  ObsidianLabPMREM,
  type StudioPmremRig,
} from './proceduralPmrem';
import { LivingChronicleActors } from './livingChronicleActors';
import {
  DisposableRegistry,
  createArchitecturalConcretePbr,
  createBrushedMetalPbr,
  createCopperPcbPbr,
  createItalianTravertinePbr,
  type PbrTextureStack,
} from './proceduralPbrFoundry';
import { createSectionCutawayMaterial } from './glslShaderLibrary';
import {
  createEventTapeSpineMaterial,
  createIdempotencyFenceMaterial,
  createPacketStreamBusMaterial,
  createSagaRollbackWaveMaterial,
} from './chronicleShaders';
import {
  HoverCalloutManager,
  SectionPlaneController,
  type CalloutAnchor,
  type ProjectedCalloutPin,
} from './spatialToolsOverlay';
import { dampValue, dampVector3, type StageScratchPool } from './studioStageRuntime';

export type LightingPreset = 'atelier' | 'daylight' | 'obsidian';
export type CameraPreset = 'hero' | 'vault' | 'crash' | 'top';

export interface ChronicleVaultCutawayState {
  showRearWall: boolean;
}

/**
 * Pure Wave 22 directional 360° cutaway for the Chronicle Durable Saga Vault Hall:
 * hides the 28m rear masonry gallery wall, pilasters & architrave signboard whenever
 * the camera orbits behind z = -4.8 so rear 180° views stay 100% unobstructed.
 */
export function computeChronicleVaultCutaway(
  camZ: number,
  out: ChronicleVaultCutawayState = { showRearWall: true },
): ChronicleVaultCutawayState {
  out.showRearWall = camZ >= -4.8;
  return out;
}

export interface ChronicleSceneInputState {
  stepStates: Record<string, StepVisualState>;
  workflowStatus: WorkflowStatus;
  hashChainValid: boolean;
  brokenAtSeqId: number | null;
  eventCount: number;
  outboxPending: number;
  outboxDispatched: number;
  fencingEpoch: number;
  zombiesBlocked: number;
  lastFencingRejected: boolean;
  activeTimerSlot: number;
  lightingPreset: LightingPreset;
  cameraPreset: CameraPreset;
  cutawayActive: boolean;
  selectedStageIndex: number | null;
  activityPhase?: ChronicleActivityPhaseId;
  lang: 'EN' | 'VI';
}

interface StageUnit {
  index: number;
  stepName: string;
  group: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshStandardMaterial;
  gyroRing: THREE.Mesh;
  baseY: number;
  worldX: number;
}

const STAGE_SPACING = 2.38;
const STAGE_START_X = -((SAGA_STEPS.length - 1) * STAGE_SPACING) / 2;

const STATE_COLOR_HEX: Record<StepVisualState, number> = {
  pending: 0x475569,
  running: 0x38bdf8,
  committed: 0x10b981,
  replayed: 0xeab308,
  crashed: 0xef4444,
  faulted: 0xf43f5e,
  compensated: 0xf59e0b,
};

const STAGE_DESCRIPTIONS_EN: readonly string[] = [
  'Locks available liquidity with optimistic RowVersion check',
  'Deterministic ML risk scoring cached in immutable log',
  'Atomic ledger debit — zero double-debits across SIGKILL',
  'Reserves multi-warehouse SKU quota before settlement',
  'Writes Transactional Outbox row in same ACID commit',
  'Emits signed cryptographic receipt & closes Saga epoch',
];

const STAGE_DESCRIPTIONS_VI: readonly string[] = [
  'Khóa số dư khả dụng kèm kiểm tra lạc quan RowVersion',
  'Chấm điểm rủi ro xác định lưu đệm vào chuỗi sự kiện',
  'Ghi nợ sổ cái nguyên tử — 0 trừ tiền kép khi SIGKILL',
  'Giữ tồn kho đa chi nhánh trước khi chốt thanh toán',
  'Ghi bảng Transactional Outbox trong cùng giao dịch ACID',
  'Phát biên nhận mật mã và chốt kỷ nguyên Saga',
];

function normalizeWorldBoxUvs(geo: THREE.BufferGeometry, texelsPerUnit = 0.5): void {
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  if (!pos || !norm || !uv) return;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));

    if (ay >= ax && ay >= az) {
      uv.setXY(i, x * texelsPerUnit, z * texelsPerUnit);
    } else if (ax >= az) {
      uv.setXY(i, z * texelsPerUnit, y * texelsPerUnit);
    } else {
      uv.setXY(i, x * texelsPerUnit, y * texelsPerUnit);
    }
  }
  uv.needsUpdate = true;
}

function createSignboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1b1612';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#d4ae64';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
    ctx.strokeStyle = 'rgba(212, 174, 100, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);

    ctx.fillStyle = '#f8ecd5';
    ctx.font = '700 40px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHRONICLE // DURABLE SAGA VAULT HALL', canvas.width / 2, 64);

    ctx.fillStyle = '#d4ae64';
    ctx.font = '600 22px "Consolas", monospace';
    ctx.fillText('.NET 10 NATIVE AOT  ·  SHA-256 EVENT STORE  ·  PGLITE PG17', canvas.width / 2, 116);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createStageNumberTexture(index: number, label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#17120e';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#d4ae64';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 248, 88);

    ctx.fillStyle = '#ecc878';
    ctx.font = '700 28px "Consolas", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`0${index + 1}`, 128, 36);

    ctx.fillStyle = '#f4eee4';
    ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(label.toUpperCase(), 128, 70);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Chamfered architectural half-shell cowl with recessed inspection bay
 * so internal glowing cores remain visible in hero view AND slice open dramatically under SectionCutawayGLSL.
 */
function createChamferedCowlGeometry(width: number, height: number, depth: number): THREE.ExtrudeGeometry {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const ch = 0.22;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + ch, -hd);
  shape.lineTo(hw - ch, -hd);
  shape.lineTo(hw, -hd + ch);
  shape.lineTo(hw, hd - ch);
  shape.lineTo(hw - ch, hd);
  shape.lineTo(-hw + ch, hd);
  shape.lineTo(-hw, hd - ch);
  shape.lineTo(-hw, -hd + ch);
  shape.closePath();

  // Hollow central core bore so cutaway exposes clean thick beveled armor walls!
  const hole = new THREE.Path();
  const r = Math.min(hw, hd) * 0.62;
  hole.absarc(0, 0, r, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 4,
    curveSegments: 24,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  normalizeWorldBoxUvs(geo, 0.55);
  return geo;
}

export class ChronicleVaultScene {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly heroAnchor = new THREE.Vector3(0, 1.3, 0);
  public readonly heroRadius = 4.8;

  private readonly registry = new DisposableRegistry();
  private readonly pmremAtelier: StudioPmremRig;
  private readonly pmremDaylight: StudioPmremRig;
  private readonly pmremObsidian: StudioPmremRig;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fog: THREE.FogExp2;

  private readonly travertinePbr: PbrTextureStack;
  private readonly concretePbr: PbrTextureStack;
  private readonly bronzePbr: PbrTextureStack;
  private readonly brassPbr: PbrTextureStack;
  private readonly titaniumPbr: PbrTextureStack;
  private readonly copperPcbPbr: PbrTextureStack;

  private readonly floorMat: THREE.MeshStandardMaterial;
  private readonly wallMat: THREE.MeshStandardMaterial;
  private readonly bronzeMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly titaniumMat: THREE.MeshStandardMaterial;
  private readonly glassDeckMat: THREE.MeshStandardMaterial;

  // 5 Active Custom GLSL Shaders
  private readonly busRailMat: THREE.ShaderMaterial;
  private readonly replayArcMat: THREE.ShaderMaterial;
  private readonly rollbackWaveMat: THREE.ShaderMaterial;
  private readonly eventTapeMat: THREE.ShaderMaterial;
  private readonly idempotencyFenceMat: THREE.ShaderMaterial;
  private readonly cutawayShroudMat: THREE.ShaderMaterial;

  private readonly sectionController = new SectionPlaneController(6.5);
  private readonly calloutManager = new HoverCalloutManager();
  private readonly stageUnits: StageUnit[] = [];
  private readonly pickables: THREE.Object3D[] = [];
  private readonly outboxCoreGroup: THREE.Group;
  private readonly outboxCoreMat: THREE.MeshStandardMaterial;
  private readonly workerShuttle: THREE.Group;
  private readonly workerBeaconOrb: THREE.Mesh;
  private readonly workerOrbMat: THREE.MeshStandardMaterial;
  private readonly timerNeedleGroup: THREE.Group;
  private readonly zombieProbeMesh: THREE.Mesh;
  private readonly zombieProbeMat: THREE.MeshStandardMaterial;
  private readonly hashBlockInstances: THREE.InstancedMesh;
  private readonly timerTeethInstances: THREE.InstancedMesh;
  private readonly livingActors: LivingChronicleActors;
  private rearWallGroup: THREE.Group | null = null;
  private readonly cutawayScratch: ChronicleVaultCutawayState = { showRearWall: true };
  private readonly bgColor = new THREE.Color('#1d1713');
  private readonly scratchColor = new THREE.Color();

  private calloutAnchors: CalloutAnchor[] = [];
  private hoveredStageIndex: number | null = null;
  private lastLightingPreset: LightingPreset | null = null;
  private currentState: ChronicleSceneInputState;

  // Balanced 3/4 architectural hero camera framing ALL landmarks unobstructed
  private orbitYaw = 0.04;
  private orbitPitch = 0.34;
  private orbitDist = 17.8;
  private targetYaw = 0.04;
  private targetPitch = 0.34;
  private targetDist = 17.8;
  private readonly camTarget = new THREE.Vector3(0.05, 1.32, -0.2);
  private readonly desiredCamTarget = new THREE.Vector3(0.05, 1.32, -0.2);
  private lastCameraPreset: CameraPreset = 'hero';
  private shockPulseClock = 0;

  public constructor(
    renderer: THREE.WebGLRenderer,
    initialState: ChronicleSceneInputState,
    shadowMapSize?: number,
  ) {
    this.currentState = initialState;

    this.camera = new THREE.PerspectiveCamera(38, 16 / 10, 0.2, 130);
    this.scene.background = this.bgColor;
    this.fog = new THREE.FogExp2('#1d1713', 0.014);
    this.scene.fog = this.fog;

    // 3 Pre-Baked PMREM IBL Environments (0ms switch cost, zero external HDRIs)
    this.pmremAtelier = this.registry.track(new AtelierSoftboxPMREM(renderer));
    this.pmremDaylight = this.registry.track(new ClinicalDaylightPMREM(renderer));
    this.pmremObsidian = this.registry.track(new ObsidianLabPMREM(renderer));

    // Lighting rig: DirectionalLight key + HemisphereLight fill + rim DirectionalLight (ZERO PointLights!)
    this.fillLight = new THREE.HemisphereLight('#f6dec2', '#35271d', 1.0);
    this.scene.add(this.fillLight);

    // Wave 19G: Hard shadow map cap <= 1024 on discrete GPU, 512 on SwiftShader/integrated
    const clampedShadowSize = Math.min(
      1024,
      shadowMapSize ?? (renderer.shadowMap.autoUpdate ? 1024 : 512),
    );
    this.keyLight = new THREE.DirectionalLight('#fff0d6', 2.75);
    this.keyLight.position.set(11, 17, 12);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(clampedShadowSize, clampedShadowSize);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 48;
    const d = 15;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight('#bad7f5', 0.85);
    this.rimLight.position.set(-12, 10, -10);
    this.scene.add(this.rimLight);

    // 6 Procedural PBR Material Stacks -> 24+ unique THREE.DataTexture instances (Rule 2 normalStrength <= 0.65!)
    this.travertinePbr = createItalianTravertinePbr({
      size: 256,
      seed: 1101,
      repeatX: 4,
      repeatY: 3,
      normalStrength: 0.55,
      registry: this.registry,
    });
    this.concretePbr = createArchitecturalConcretePbr({
      size: 256,
      seed: 1102,
      repeatX: 3,
      repeatY: 2,
      normalStrength: 0.52,
      registry: this.registry,
    });
    this.bronzePbr = createBrushedMetalPbr({
      preset: 'fluted-bronze',
      size: 256,
      seed: 1103,
      repeatX: 2,
      repeatY: 2,
      normalStrength: 0.54,
      registry: this.registry,
    });
    this.brassPbr = createBrushedMetalPbr({
      preset: 'champagne-gold',
      size: 256,
      seed: 1104,
      repeatX: 2,
      repeatY: 1,
      normalStrength: 0.48,
      registry: this.registry,
    });
    this.titaniumPbr = createBrushedMetalPbr({
      preset: 'brushed-titanium',
      size: 256,
      seed: 1105,
      repeatX: 2,
      repeatY: 2,
      normalStrength: 0.5,
      registry: this.registry,
    });
    this.copperPcbPbr = createCopperPcbPbr({
      size: 256,
      seed: 1106,
      repeatX: 6,
      repeatY: 2,
      normalStrength: 0.58,
      registry: this.registry,
    });

    this.floorMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#b8a48c',
        map: this.travertinePbr.map,
        normalMap: this.travertinePbr.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: this.travertinePbr.roughnessMap,
        roughness: 0.72,
        metalness: 0.06,
      }),
    );

    this.wallMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#4c3e34',
        map: this.concretePbr.map,
        normalMap: this.concretePbr.normalMap,
        normalScale: new THREE.Vector2(0.24, 0.24),
        roughnessMap: this.concretePbr.roughnessMap,
        roughness: 0.82,
        metalness: 0.08,
      }),
    );

    this.bronzeMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#73563c',
        map: this.bronzePbr.map,
        normalMap: this.bronzePbr.normalMap,
        normalScale: new THREE.Vector2(0.24, 0.24),
        roughnessMap: this.bronzePbr.roughnessMap,
        metalnessMap: this.bronzePbr.metalnessMap,
        roughness: 0.34,
        metalness: 0.84,
      }),
    );

    this.brassMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#d8b268',
        map: this.brassPbr.map,
        normalMap: this.brassPbr.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: this.brassPbr.roughnessMap,
        metalnessMap: this.brassPbr.metalnessMap,
        roughness: 0.26,
        metalness: 0.9,
      }),
    );

    this.titaniumMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#8f9aa8',
        map: this.titaniumPbr.map,
        normalMap: this.titaniumPbr.normalMap,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughnessMap: this.titaniumPbr.roughnessMap,
        metalnessMap: this.titaniumPbr.metalnessMap,
        roughness: 0.3,
        metalness: 0.86,
      }),
    );

    this.glassDeckMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#bde0e4',
        roughness: 0.14,
        metalness: 0.15,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    );

    // 5 Active Custom GLSL Shaders
    this.busRailMat = this.registry.track(createPacketStreamBusMaterial({ speed: 1.55, mode: 0 }));
    this.replayArcMat = this.registry.track(createPacketStreamBusMaterial({ speed: 1.9, mode: 1, opacity: 0.9 }));
    this.rollbackWaveMat = this.registry.track(createSagaRollbackWaveMaterial());
    this.eventTapeMat = this.registry.track(createEventTapeSpineMaterial());
    this.idempotencyFenceMat = this.registry.track(createIdempotencyFenceMaterial());
    this.cutawayShroudMat = this.registry.track(
      createSectionCutawayMaterial({
        baseColorHex: '#594b40',
        pocheColorHex: '#251e19',
        rimColorHex: '#f0c468',
        rimWidth: 0.16,
        cutHeight: 6.5,
        cutEnabled: false,
      }),
    );
    this.sectionController.registerCutawayMaterial(this.cutawayShroudMat);

    // Build all architectural & interactive assemblies (instanced to stay <= 72 drawCalls & ~36k tris!)
    this.buildArchitecturalVaultHall();
    this.hashBlockInstances = this.buildSubFloorEventVault();
    this.buildSixStageSagaBridge();

    const outbox = this.buildPgliteOutboxVault();
    this.outboxCoreGroup = outbox.coreGroup;
    this.outboxCoreMat = outbox.coreMat;

    const fence = this.buildIdempotencyFencePortal();
    this.zombieProbeMesh = fence.probeMesh;
    this.zombieProbeMat = fence.probeMat;

    const wheel = this.buildDurableTimerWheelSculpture();
    this.timerTeethInstances = wheel.teeth;
    this.timerNeedleGroup = wheel.needle;

    const shuttle = this.buildWorkerShuttle();
    this.workerShuttle = shuttle.group;
    this.workerBeaconOrb = shuttle.beaconOrb;
    this.workerOrbMat = shuttle.orbMat;

    // Wave 21C Context-Authentic Horological Automata Ensemble:
    // Articulated Brass WAL-Recorder Stylus Arm, SHA-256 Chronometer Gear Train,
    // Overhead Pneumatic Event-Capsule Rail, Failover Relay Crane & Replay Console
    this.livingActors = new LivingChronicleActors({
      bronzeMat: this.bronzeMat,
      brassMat: this.brassMat,
      titaniumMat: this.titaniumMat,
    });
    this.scene.add(this.livingActors.rootGroup);

    this.applyLightingPreset(initialState.lightingPreset, renderer, true);
    this.setCameraPreset(initialState.cameraPreset, true);
    this.syncStateToScene(initialState, renderer);
  }

  private buildArchitecturalVaultHall(): void {
    const hallGroup = new THREE.Group();
    hallGroup.name = 'chronicle-vault-hall';

    // Four honed travertine floor slabs framing the recessed glass vault trench
    const slabSpecs: readonly [number, number, number, number, number, number][] = [
      [28, 0.5, 5.2, 0, -0.26, -4.45],
      [28, 0.5, 5.8, 0, -0.26, 4.75],
      [6.2, 0.5, 3.7, -10.9, -0.26, 0],
      [6.2, 0.5, 3.7, 10.9, -0.26, 0],
    ];
    for (const [w, h, d, x, y, z] of slabSpecs) {
      const geo = new THREE.BoxGeometry(w, h, d);
      normalizeWorldBoxUvs(geo, 0.35);
      const mesh = new THREE.Mesh(geo, this.floorMat);
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      hallGroup.add(mesh);
    }

    // Recessed vault trough walls & polished brass coping rims (instanced = 2 drawCalls!)
    const copingGeo = new THREE.BoxGeometry(15.6, 0.14, 0.22);
    const copingInst = new THREE.InstancedMesh(copingGeo, this.brassMat, 2);
    const trenchWallGeo = new THREE.BoxGeometry(15.6, 1.05, 0.18);
    const trenchInst = new THREE.InstancedMesh(trenchWallGeo, this.bronzeMat, 2);
    const dummy = new THREE.Object3D();
    [-1, 1].forEach((zSign, idx) => {
      dummy.position.set(0, 0.04, zSign * 1.9);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      copingInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(0, -0.52, zSign * 1.88);
      dummy.updateMatrix();
      trenchInst.setMatrixAt(idx, dummy.matrix);
    });
    copingInst.castShadow = true;
    copingInst.receiveShadow = true;
    trenchInst.receiveShadow = true;
    hallGroup.add(copingInst, trenchInst);

    // Sub-floor Copper PCB Foundation Deck (uses all 5 copper PCB PBR maps)
    const pcbMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#2d3a35',
        map: this.copperPcbPbr.map,
        normalMap: this.copperPcbPbr.normalMap,
        normalScale: new THREE.Vector2(0.24, 0.24),
        roughnessMap: this.copperPcbPbr.roughnessMap,
        metalnessMap: this.copperPcbPbr.metalnessMap,
        emissive: '#0e3b2e',
        emissiveMap: this.copperPcbPbr.emissiveMap,
        emissiveIntensity: 0.45,
        roughness: 0.46,
        metalness: 0.55,
      }),
    );
    const subFloorGeo = new THREE.BoxGeometry(15.5, 0.18, 3.6);
    normalizeWorldBoxUvs(subFloorGeo, 0.45);
    const subFloor = new THREE.Mesh(subFloorGeo, pcbMat);
    subFloor.position.set(0, -1.04, 0);
    subFloor.receiveShadow = true;
    hallGroup.add(subFloor);

    // Rear Architectural Gallery Wall + Dado Rail + Top Cornice + Pilasters + Signboard (360° cutaway wing!)
    const rearWallGroup = new THREE.Group();
    rearWallGroup.name = 'chronicle-rear-gallery-wall';

    const rearWallGeo = new THREE.BoxGeometry(28.0, 6.8, 0.55);
    normalizeWorldBoxUvs(rearWallGeo, 0.35);
    const rearWall = new THREE.Mesh(rearWallGeo, this.wallMat);
    rearWall.position.set(0, 3.3, -6.2);
    rearWall.receiveShadow = true;
    rearWallGroup.add(rearWall);

    const dadoRail = new THREE.Mesh(new THREE.BoxGeometry(27.0, 0.14, 0.18), this.brassMat);
    dadoRail.position.set(0, 1.55, -5.86);
    rearWallGroup.add(dadoRail);

    const upperCornice = new THREE.Mesh(new THREE.BoxGeometry(28.2, 0.36, 0.92), this.bronzeMat);
    upperCornice.position.set(0, 6.55, -5.85);
    rearWallGroup.add(upperCornice);

    // 4 Flanking Pilasters ONLY outside the center bay (x = -11.4, -7.2, +7.2, +11.4)
    // Guarantees 100% UNOBSTRUCTED rear bay signboard across all 4 text corners (Rule 13!)
    const pilasterXs = [-11.4, -7.2, 7.2, 11.4];
    const pilGeo = new THREE.BoxGeometry(0.72, 6.3, 0.72);
    normalizeWorldBoxUvs(pilGeo, 0.45);
    const capGeo = new THREE.BoxGeometry(0.92, 0.24, 0.92);
    const pilInst = new THREE.InstancedMesh(pilGeo, this.wallMat, pilasterXs.length);
    const baseInst = new THREE.InstancedMesh(capGeo, this.bronzeMat, pilasterXs.length);
    const capInst = new THREE.InstancedMesh(capGeo, this.brassMat, pilasterXs.length);
    pilasterXs.forEach((px, idx) => {
      dummy.position.set(px, 3.15, -5.74);
      dummy.updateMatrix();
      pilInst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(px, 0.12, -5.74);
      dummy.updateMatrix();
      baseInst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(px, 6.26, -5.74);
      dummy.updateMatrix();
      capInst.setMatrixAt(idx, dummy.matrix);
    });
    pilInst.castShadow = true;
    pilInst.receiveShadow = true;
    rearWallGroup.add(pilInst, baseInst, capInst);

    // Rear Bay Structural Signboard mounted cleanly forward & unobstructed in the open central architrave!
    const signTex = this.registry.track(createSignboardTexture());
    const signMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        map: signTex,
        emissiveMap: signTex,
        emissive: '#ffffff',
        emissiveIntensity: 0.38,
        roughness: 0.36,
        metalness: 0.22,
      }),
    );
    const signBacking = new THREE.Mesh(new THREE.BoxGeometry(10.6, 1.56, 0.22), this.bronzeMat);
    signBacking.position.set(0, 4.78, -5.72);
    rearWallGroup.add(signBacking);

    const signFace = new THREE.Mesh(new THREE.PlaneGeometry(10.2, 1.38), signMat);
    signFace.position.set(0, 4.78, -5.59);
    rearWallGroup.add(signFace);

    this.rearWallGroup = rearWallGroup;
    hallGroup.add(rearWallGroup);

    this.scene.add(hallGroup);
  }

  private buildSubFloorEventVault(): THREE.InstancedMesh {
    const vaultGroup = new THREE.Group();
    vaultGroup.name = 'subfloor-sha256-vault';
    vaultGroup.userData.isHeroSubject = true;

    const tapeGeo = new THREE.PlaneGeometry(14.8, 1.18, 32, 2);
    const tapeMesh = new THREE.Mesh(tapeGeo, this.eventTapeMat);
    tapeMesh.rotation.x = -Math.PI / 2;
    tapeMesh.position.set(0, -0.88, 0);
    tapeMesh.userData.isHeroSubject = true;
    vaultGroup.add(tapeMesh);

    // Twin burnished brass guide tracks (1 InstancedMesh = 1 drawCall)
    const trackGeo = new THREE.BoxGeometry(15.0, 0.08, 0.1);
    const trackInst = new THREE.InstancedMesh(trackGeo, this.brassMat, 2);
    const dummy = new THREE.Object3D();
    [-0.66, 0.66].forEach((zOff, idx) => {
      dummy.position.set(0, -0.86, zOff);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trackInst.setMatrixAt(idx, dummy.matrix);
    });
    vaultGroup.add(trackInst);

    // 1 InstancedMesh of 36 sculpted chamfered SHA-256 hash-block prisms (1 drawCall, ~3,400 tris!)
    const blockGeo = new THREE.CylinderGeometry(0.15, 0.17, 0.28, 12, 2);
    const blockMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#22c55e',
        emissive: '#065f46',
        emissiveIntensity: 0.62,
        roughness: 0.26,
        metalness: 0.72,
      }),
    );
    const count = 36;
    const inst = new THREE.InstancedMesh(blockGeo, blockMat, count);
    inst.receiveShadow = true;
    inst.userData.isHeroSubject = true;

    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const row = i % 2 === 0 ? -1 : 1;
      const col = Math.floor(i / 2);
      const x = -6.7 + (col / 17) * 13.4;
      dummy.position.set(x, -0.74, row * 1.15);
      dummy.rotation.set(0, Math.PI / 6, 0);
      dummy.scale.set(1, 0.82 + (i % 3) * 0.22, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.setHex(i % 3 === 0 ? 0xd9a84e : 0x10b981);
      inst.setColorAt(i, color);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    vaultGroup.add(inst);

    // Translucent glass walkway deck + instanced brass cross-ribs
    const glassDeck = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.08, 3.25), this.glassDeckMat);
    glassDeck.position.set(0, 0.02, 0);
    vaultGroup.add(glassDeck);

    const ribGeo = new THREE.BoxGeometry(0.14, 0.14, 3.45);
    const ribInst = new THREE.InstancedMesh(ribGeo, this.brassMat, SAGA_STEPS.length);
    for (let i = 0; i < SAGA_STEPS.length; i++) {
      dummy.position.set(STAGE_START_X + i * STAGE_SPACING, -0.05, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      ribInst.setMatrixAt(i, dummy.matrix);
    }
    vaultGroup.add(ribInst);

    this.scene.add(vaultGroup);
    return inst;
  }

  private buildSixStageSagaBridge(): void {
    const bridgeGroup = new THREE.Group();
    bridgeGroup.name = 'six-stage-saga-bridge';
    bridgeGroup.userData.isHeroSubject = true;

    // Instanced structural hardware across all 6 stages -> huge triangle detail with minimal drawCalls!
    const pylonGeo = new THREE.CylinderGeometry(0.13, 0.18, 1.04, 24);
    const pylonInst = new THREE.InstancedMesh(pylonGeo, this.bronzeMat, SAGA_STEPS.length * 2);
    pylonInst.castShadow = true;
    pylonInst.receiveShadow = true;

    const pedestalGeo = new THREE.CylinderGeometry(0.84, 0.94, 0.24, 32);
    const pedestalInst = new THREE.InstancedMesh(pedestalGeo, this.bronzeMat, SAGA_STEPS.length);
    pedestalInst.castShadow = true;
    pedestalInst.receiveShadow = true;

    const crownCollarGeo = new THREE.TorusGeometry(0.58, 0.075, 12, 32);
    const crownInst = new THREE.InstancedMesh(crownCollarGeo, this.brassMat, SAGA_STEPS.length);
    crownInst.castShadow = true;

    const quartzSleeveGeo = new THREE.CylinderGeometry(0.52, 0.52, 1.62, 28, 1, true);
    const quartzSleeveMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#d8eef2',
        roughness: 0.12,
        metalness: 0.12,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const sleeveInst = new THREE.InstancedMesh(quartzSleeveGeo, quartzSleeveMat, SAGA_STEPS.length);

    // Sculpted hollow-bore chamfered armor cowls (SectionCutawayGLSL slices these down cleanly!)
    const cowlGeo = createChamferedCowlGeometry(1.42, 1.48, 1.42);
    const coreGeo = new THREE.CylinderGeometry(0.36, 0.36, 1.68, 24);
    const gyroGeo = new THREE.TorusGeometry(0.76, 0.045, 10, 28);

    // Helical copper/brass durable checkpoint coil geometry for cutaway inspection chambers (2, 3, 4)
    const coilPts: THREE.Vector3[] = [];
    for (let s = 0; s <= 40; s++) {
      const ang = (s / 40) * Math.PI * 6;
      coilPts.push(new THREE.Vector3(Math.cos(ang) * 0.45, 0.36 + (s / 40) * 1.18, Math.sin(ang) * 0.45));
    }
    const coilGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 40, 0.032, 8, false);

    const dummy = new THREE.Object3D();

    SAGA_STEPS.forEach((stepName, idx) => {
      const x = STAGE_START_X + idx * STAGE_SPACING;

      // Grounded twin pylons
      [-0.52, 0.52].forEach((zOff, pIdx) => {
        dummy.position.set(x, -0.46, zOff);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pylonInst.setMatrixAt(idx * 2 + pIdx, dummy.matrix);
      });

      // Machined bronze base flange pedestal
      dummy.position.set(x, 0.18, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pedestalInst.setMatrixAt(idx, dummy.matrix);

      // Crown collar ring
      dummy.position.set(x, 1.94, 0);
      dummy.rotation.set(Math.PI / 2, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      crownInst.setMatrixAt(idx, dummy.matrix);

      // Quartz containment cylinder
      dummy.position.set(x, 1.14, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sleeveInst.setMatrixAt(idx, dummy.matrix);

      const unitGroup = new THREE.Group();
      unitGroup.position.set(x, 0.08, 0);
      unitGroup.userData.isHeroSubject = true;
      unitGroup.userData.stageIndex = idx;

      // Outer chamfered architectural cowl (Stages 2, 3, 4 use SectionCutawayGLSL!)
      const isCutawayChamber = idx === 1 || idx === 2 || idx === 3;
      const outerCasing = new THREE.Mesh(
        cowlGeo,
        isCutawayChamber ? this.cutawayShroudMat : this.titaniumMat,
      );
      outerCasing.position.set(0, 0.22, 0);
      outerCasing.castShadow = true;
      outerCasing.receiveShadow = true;
      outerCasing.userData.stageIndex = idx;
      outerCasing.userData.isHeroSubject = true;
      unitGroup.add(outerCasing);
      this.pickables.push(outerCasing);

      // Internal illuminated checkpoint core rising cleanly into the brass crown collar!
      const coreMat = this.registry.track(
        new THREE.MeshStandardMaterial({
          color: '#1b2430',
          emissive: '#10b981',
          emissiveIntensity: 0.95,
          roughness: 0.2,
          metalness: 0.62,
        }),
      );
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.position.set(0, 1.14, 0);
      coreMesh.userData.stageIndex = idx;
      coreMesh.userData.isHeroSubject = true;
      unitGroup.add(coreMesh);
      this.pickables.push(coreMesh);

      if (isCutawayChamber) {
        const coilMesh = new THREE.Mesh(coilGeo, this.brassMat);
        coilMesh.userData.isHeroSubject = true;
        unitGroup.add(coilMesh);
      }

      // Glowing horizontal status gyro ring
      const haloMat = this.registry.track(
        new THREE.MeshStandardMaterial({
          color: '#d8b268',
          emissive: '#10b981',
          emissiveIntensity: 1.0,
          roughness: 0.22,
          metalness: 0.85,
        }),
      );
      const gyroRing = new THREE.Mesh(gyroGeo, haloMat);
      gyroRing.rotation.x = Math.PI / 2;
      gyroRing.position.set(0, 1.16, 0);
      unitGroup.add(gyroRing);

      // Front engraved brass nameplate
      const plateTex = this.registry.track(createStageNumberTexture(idx, stepName));
      const plateMat = this.registry.track(
        new THREE.MeshStandardMaterial({
          map: plateTex,
          emissiveMap: plateTex,
          emissive: '#ffffff',
          emissiveIntensity: 0.3,
          roughness: 0.32,
          metalness: 0.38,
        }),
      );
      const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.4), plateMat);
      plateMesh.position.set(0, 0.44, 0.79);
      unitGroup.add(plateMesh);

      bridgeGroup.add(unitGroup);
      this.stageUnits.push({
        index: idx,
        stepName,
        group: unitGroup,
        coreMat,
        haloMat,
        gyroRing,
        baseY: 0.08,
        worldX: x,
      });
    });

    bridgeGroup.add(pylonInst, pedestalInst, crownInst, sleeveInst);

    // Twin Bidirectional Monotonic Epoch Fencing Optical Bus Rails (PacketStreamBusGLSL)
    const railSpan = (SAGA_STEPS.length - 1) * STAGE_SPACING + 1.2;
    const busTubeGeo = new THREE.CylinderGeometry(0.085, 0.085, railSpan, 18, 24, true);
    busTubeGeo.rotateZ(Math.PI / 2);
    const bracketGeo = new THREE.BoxGeometry(railSpan + 0.4, 0.05, 0.08);
    const bracketInst = new THREE.InstancedMesh(bracketGeo, this.brassMat, 2);

    [-0.64, 0.64].forEach((zOff, idx) => {
      const busRail = new THREE.Mesh(busTubeGeo, this.busRailMat);
      busRail.position.set(0, 1.28, zOff);
      busRail.userData.isHeroSubject = true;
      bridgeGroup.add(busRail);

      dummy.position.set(0, 1.15, zOff);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bracketInst.setMatrixAt(idx, dummy.matrix);
    });
    bridgeGroup.add(bracketInst);

    // Arched Overhead Golden Deterministic Replay Bypass Conduit spanning Stages 1 -> 2 -> 3
    const replayCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(STAGE_START_X, 2.02, 0),
      new THREE.Vector3(STAGE_START_X + STAGE_SPACING, 3.25, -0.25),
      new THREE.Vector3(STAGE_START_X + STAGE_SPACING * 2, 2.02, 0),
    ]);
    const replayArcGeo = new THREE.TubeGeometry(replayCurve, 56, 0.078, 14, false);
    const replayArc = new THREE.Mesh(replayArcGeo, this.replayArcMat);
    replayArc.userData.isHeroSubject = true;
    bridgeGroup.add(replayArc);

    // Sweeping Volumetric Saga Rollback & Replay Wave Curtain along bridge front edge (SagaRollbackWaveGLSL)
    const waveGeo = new THREE.PlaneGeometry(railSpan, 1.24, 48, 4);
    const waveMesh = new THREE.Mesh(waveGeo, this.rollbackWaveMat);
    waveMesh.position.set(0, 1.08, 1.12);
    waveMesh.userData.isHeroSubject = true;
    bridgeGroup.add(waveMesh);

    this.scene.add(bridgeGroup);
  }

  private buildPgliteOutboxVault(): {
    coreGroup: THREE.Group;
    coreMat: THREE.MeshStandardMaterial;
  } {
    const outboxGroup = new THREE.Group();
    const vaultX = STAGE_START_X + 4 * STAGE_SPACING; // Beneath/forward of Stage 5 without occluding nameplate
    outboxGroup.position.set(vaultX, 0, 3.25);
    outboxGroup.userData.isHeroSubject = true;

    const flange = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.28, 0.22, 40), this.bronzeMat);
    flange.position.y = 0.11;
    flange.castShadow = true;
    flange.receiveShadow = true;
    outboxGroup.add(flange);

    const domeMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#c9e8e4',
        roughness: 0.14,
        metalness: 0.15,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      }),
    );
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.96, 0.72, 40, 1, true), domeMat);
    housing.position.y = 0.58;
    outboxGroup.add(housing);

    const topCap = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.068, 16, 48), this.brassMat);
    topCap.rotation.x = Math.PI / 2;
    topCap.position.y = 0.94;
    outboxGroup.add(topCap);

    // Sculpted rotating PostgreSQL 17 WAL Platter Stack + Helical Outbox Ring
    const coreGroup = new THREE.Group();
    coreGroup.position.y = 0.56;
    const coreMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#112c26',
        emissive: '#10b981',
        emissiveIntensity: 0.9,
        roughness: 0.24,
        metalness: 0.72,
      }),
    );
    const innerSpindle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.62, 32), coreMat);
    coreGroup.add(innerSpindle);

    // 3 stacked brushed-titanium WAL platter rings (1 InstancedMesh)
    const platterGeo = new THREE.TorusGeometry(0.62, 0.055, 14, 40);
    const platterInst = new THREE.InstancedMesh(platterGeo, this.titaniumMat, 3);
    const dummy = new THREE.Object3D();
    [-0.18, 0, 0.18].forEach((yOff, idx) => {
      dummy.position.set(0, yOff, 0);
      dummy.rotation.set(Math.PI / 2, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      platterInst.setMatrixAt(idx, dummy.matrix);
    });
    coreGroup.add(platterInst);
    outboxGroup.add(coreGroup);

    // Optical transfer pipe linking Stage 5 (PublishOutbox) -> PGlite Outbox Vault
    const pipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.05, -2.5),
      new THREE.Vector3(0, 0.82, -1.4),
      new THREE.Vector3(0, 0.64, -0.6),
    ]);
    const pipeMesh = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 32, 0.075, 12, false), this.busRailMat);
    outboxGroup.add(pipeMesh);

    this.scene.add(outboxGroup);
    return { coreGroup, coreMat };
  }

  private buildIdempotencyFencePortal(): {
    probeMesh: THREE.Mesh;
    probeMat: THREE.MeshStandardMaterial;
  } {
    const portalGroup = new THREE.Group();
    portalGroup.position.set(STAGE_START_X - 1.65, 0, 0);
    portalGroup.userData.isHeroSubject = true;

    const postGeo = new THREE.BoxGeometry(0.24, 3.05, 0.28);
    normalizeWorldBoxUvs(postGeo, 0.6);
    const postInst = new THREE.InstancedMesh(postGeo, this.bronzeMat, 2);
    const footGeo = new THREE.BoxGeometry(0.48, 0.16, 0.48);
    const footInst = new THREE.InstancedMesh(footGeo, this.brassMat, 2);
    const dummy = new THREE.Object3D();
    [-1.42, 1.42].forEach((zOff, idx) => {
      dummy.position.set(0, 1.52, zOff);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(0, 0.08, zOff);
      dummy.updateMatrix();
      footInst.setMatrixAt(idx, dummy.matrix);
    });
    postInst.castShadow = true;
    portalGroup.add(postInst, footInst);

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 3.24), this.brassMat);
    lintel.position.set(0, 3.05, 0);
    portalGroup.add(lintel);

    const shieldMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.74, 2.74, 4, 4), this.idempotencyFenceMat);
    shieldMesh.rotation.y = Math.PI / 2;
    shieldMesh.position.set(0, 1.55, 0);
    portalGroup.add(shieldMesh);

    const probeMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 1.4,
        roughness: 0.2,
        metalness: 0.6,
      }),
    );
    const probeGeo = new THREE.ConeGeometry(0.16, 0.72, 16);
    probeGeo.rotateZ(-Math.PI / 2);
    const probeMesh = new THREE.Mesh(probeGeo, probeMat);
    probeMesh.position.set(-0.92, 1.55, 0);
    probeMesh.visible = false;
    portalGroup.add(probeMesh);

    this.scene.add(portalGroup);
    return { probeMesh, probeMat };
  }

  private buildDurableTimerWheelSculpture(): {
    teeth: THREE.InstancedMesh;
    needle: THREE.Group;
  } {
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(STAGE_START_X + 5 * STAGE_SPACING + 2.05, 0.14, -1.75);
    wheelGroup.rotation.x = 0.28;

    const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.66, 0.34, 40), this.bronzeMat);
    basePlinth.position.y = -0.02;
    basePlinth.castShadow = true;
    basePlinth.receiveShadow = true;
    wheelGroup.add(basePlinth);

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.28, 0.085, 20, 56), this.brassMat);
    outerRing.rotation.x = Math.PI / 2;
    outerRing.position.y = 0.24;
    wheelGroup.add(outerRing);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.32, 32), this.titaniumMat);
    hub.position.y = 0.26;
    wheelGroup.add(hub);

    // 1 InstancedMesh of 64 hashed-bucket timer wheel teeth (1 drawCall!)
    const toothGeo = new THREE.BoxGeometry(0.05, 0.14, 0.22);
    const toothMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#d4ae64',
        emissive: '#3b2b10',
        emissiveIntensity: 0.35,
        roughness: 0.3,
        metalness: 0.85,
      }),
    );
    const teeth = new THREE.InstancedMesh(toothGeo, toothMat, 64);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let s = 0; s < 64; s++) {
      const ang = (s / 64) * Math.PI * 2;
      const r = 1.08;
      dummy.position.set(Math.cos(ang) * r, 0.24, Math.sin(ang) * r);
      dummy.rotation.set(0, -ang + Math.PI / 2, 0);
      dummy.scale.set(1, s % 8 === 0 ? 1.45 : 0.9, 1);
      dummy.updateMatrix();
      teeth.setMatrixAt(s, dummy.matrix);
      col.setHex(s % 8 === 0 ? 0xfbbf24 : 0x94a3b8);
      teeth.setColorAt(s, col);
    }
    teeth.instanceMatrix.needsUpdate = true;
    if (teeth.instanceColor) teeth.instanceColor.needsUpdate = true;
    wheelGroup.add(teeth);

    const needleGroup = new THREE.Group();
    needleGroup.position.y = 0.38;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.05, 0.07), this.brassMat);
    arm.position.x = 0.46;
    needleGroup.add(arm);
    wheelGroup.add(needleGroup);

    this.scene.add(wheelGroup);
    return { teeth, needle: needleGroup };
  }

  private buildWorkerShuttle(): {
    group: THREE.Group;
    beaconOrb: THREE.Mesh;
    orbMat: THREE.MeshStandardMaterial;
  } {
    // Rule 4 Grounding: Clamped directly onto the y = 1.28, z = 0.64 Monotonic Epoch Fencing Bus Rail!
    const group = new THREE.Group();
    group.position.set(STAGE_START_X + STAGE_SPACING * 0.5, 1.28, 0.64);
    group.userData.isHeroSubject = true;

    const sleeveGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.44, 16);
    sleeveGeo.rotateZ(Math.PI / 2);
    const sleeve = new THREE.Mesh(sleeveGeo, this.bronzeMat);
    sleeve.castShadow = true;
    group.add(sleeve);

    [-0.19, 0.19].forEach((xOff) => {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.024, 10, 20), this.brassMat);
      collar.rotation.y = Math.PI / 2;
      collar.position.x = xOff;
      group.add(collar);
    });

    const yokeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 0.34, 14), this.brassMat);
    yokeStem.position.y = 0.24;
    group.add(yokeStem);

    const orbMat = this.registry.track(
      new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        emissive: '#10b981',
        emissiveIntensity: 1.15,
        roughness: 0.18,
        metalness: 0.55,
      }),
    );
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.21, 2), orbMat);
    orb.position.y = 0.48;
    orb.name = 'shuttle-beacon-orb';
    group.add(orb);

    const gimbal = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 10, 24), this.brassMat);
    gimbal.rotation.x = Math.PI / 2;
    gimbal.position.y = 0.48;
    group.add(gimbal);

    this.scene.add(group);
    return { group, beaconOrb: orb, orbMat };
  }

  public applyLightingPreset(
    preset: LightingPreset,
    renderer: THREE.WebGLRenderer,
    force = false,
  ): void {
    if (!force && this.lastLightingPreset === preset) return;
    this.lastLightingPreset = preset;

    if (preset === 'daylight') {
      this.pmremDaylight.applyToScene(this.scene, 1.0);
      this.bgColor.set('#dfe6ee');
      this.fog.color.set('#dfe6ee');
      this.fog.density = 0.009;
      this.keyLight.color.set('#ffffff');
      this.keyLight.intensity = 3.05;
      this.fillLight.color.set('#edf4fc');
      this.fillLight.groundColor.set('#9e9588');
      this.fillLight.intensity = 1.25;
      this.rimLight.color.set('#b8d4f5');
      this.rimLight.intensity = 0.72;
      this.floorMat.color.set('#e8dfd1');
      this.wallMat.color.set('#d2ccc2');
      this.cutawayShroudMat.uniforms.uBaseColor.value.set('#8f8b85');
      this.cutawayShroudMat.uniforms.uAmbientColor.value.set('#c4d3e3');
      this.eventTapeMat.uniforms.uDaylightFactor.value = 1.0;
      renderer.toneMappingExposure = 1.04;
    } else if (preset === 'obsidian') {
      this.pmremObsidian.applyToScene(this.scene, 0.96);
      this.bgColor.set('#0c1018');
      this.fog.color.set('#0c1018');
      this.fog.density = 0.018;
      this.keyLight.color.set('#d9ecff');
      this.keyLight.intensity = 2.15;
      this.fillLight.color.set('#7aa4d6');
      this.fillLight.groundColor.set('#141110');
      this.fillLight.intensity = 0.68;
      this.rimLight.color.set('#f5a856');
      this.rimLight.intensity = 0.95;
      this.floorMat.color.set('#584c40');
      this.wallMat.color.set('#232732');
      this.cutawayShroudMat.uniforms.uBaseColor.value.set('#282d38');
      this.cutawayShroudMat.uniforms.uAmbientColor.value.set('#547096');
      this.eventTapeMat.uniforms.uDaylightFactor.value = 0.0;
      renderer.toneMappingExposure = 1.08;
    } else {
      this.pmremAtelier.applyToScene(this.scene, 1.06);
      this.bgColor.set('#1d1713');
      this.fog.color.set('#1d1713');
      this.fog.density = 0.014;
      this.keyLight.color.set('#fff0d6');
      this.keyLight.intensity = 2.75;
      this.fillLight.color.set('#f6dec2');
      this.fillLight.groundColor.set('#382a20');
      this.fillLight.intensity = 1.0;
      this.rimLight.color.set('#bad7f5');
      this.rimLight.intensity = 0.85;
      this.floorMat.color.set('#b9a58c');
      this.wallMat.color.set('#4c3e34');
      this.cutawayShroudMat.uniforms.uBaseColor.value.set('#594b40');
      this.cutawayShroudMat.uniforms.uAmbientColor.value.set('#b8a898');
      this.eventTapeMat.uniforms.uDaylightFactor.value = 0.25;
      renderer.toneMappingExposure = 1.08;
    }

    if (!renderer.shadowMap.autoUpdate) {
      renderer.shadowMap.needsUpdate = true;
    }
  }

  public setCameraPreset(preset: CameraPreset, instant = false): void {
    this.lastCameraPreset = preset;
    if (preset === 'vault') {
      this.targetYaw = 0.36;
      this.targetPitch = 0.26;
      this.targetDist = 9.4;
      this.desiredCamTarget.set(2.2, 0.28, 1.35);
    } else if (preset === 'crash') {
      this.targetYaw = -0.18;
      this.targetPitch = 0.44;
      this.targetDist = 6.2;
      this.desiredCamTarget.set(STAGE_START_X + 2 * STAGE_SPACING, 1.15, 0.0);
    } else if (preset === 'top') {
      this.targetYaw = 0.0;
      this.targetPitch = 1.24;
      this.targetDist = 17.4;
      this.desiredCamTarget.set(0.0, 0.45, 0.2);
    } else {
      // Hero 3/4 architectural framing: ALL 6 chambers + Fence Portal + Outbox Vault + Timer Wheel + Unobstructed Signboard!
      this.targetYaw = 0.04;
      this.targetPitch = 0.34;
      this.targetDist = 17.8;
      this.desiredCamTarget.set(0.05, 1.32, -0.2);
    }

    if (instant) {
      this.orbitYaw = this.targetYaw;
      this.orbitPitch = this.targetPitch;
      this.orbitDist = this.targetDist;
      this.camTarget.copy(this.desiredCamTarget);
      this.applyCameraTransform();
    }
  }

  public orbitBy(deltaX: number, deltaY: number): void {
    this.targetYaw -= deltaX * 0.0065;
    this.targetPitch = Math.max(0.1, Math.min(1.48, this.targetPitch + deltaY * 0.0055));
  }

  public panBy(deltaX: number, deltaY: number): void {
    const panScale = 0.0022 * this.orbitDist;
    const rightX = Math.cos(this.orbitYaw);
    const rightZ = -Math.sin(this.orbitYaw);
    const fwdX = -Math.sin(this.orbitYaw);
    const fwdZ = -Math.cos(this.orbitYaw);
    this.desiredCamTarget.x = Math.max(
      -9.5,
      Math.min(9.5, this.desiredCamTarget.x - (deltaX * rightX - deltaY * fwdX) * panScale),
    );
    this.desiredCamTarget.z = Math.max(
      -4.5,
      Math.min(4.5, this.desiredCamTarget.z - (deltaX * rightZ - deltaY * fwdZ) * panScale),
    );
  }

  public zoomBy(deltaFactor: number): void {
    this.targetDist = Math.max(5.2, Math.min(24.0, this.targetDist * deltaFactor));
  }

  public resetCamera(): void {
    this.setCameraPreset('hero', false);
  }

  public getCurrentCameraPose(): ChronicleCameraPose {
    return {
      yaw: this.orbitYaw,
      pitch: this.orbitPitch,
      dist: this.orbitDist,
      targetX: this.camTarget.x,
      targetY: this.camTarget.y,
      targetZ: this.camTarget.z,
    };
  }

  public applyCameraPoseDirect(pose: Readonly<ChronicleCameraPose>): void {
    this.orbitYaw = pose.yaw;
    this.orbitPitch = pose.pitch;
    this.orbitDist = pose.dist;
    this.targetYaw = pose.yaw;
    this.targetPitch = pose.pitch;
    this.targetDist = pose.dist;
    this.camTarget.set(pose.targetX, pose.targetY, pose.targetZ);
    this.desiredCamTarget.set(pose.targetX, pose.targetY, pose.targetZ);
    this.applyCameraTransform();
  }

  public raycastStage(
    ndcX: number,
    ndcY: number,
    scratch: StageScratchPool,
  ): number | null {
    scratch.vec2A.set(ndcX, ndcY);
    scratch.raycaster.setFromCamera(scratch.vec2A, this.camera);
    const hits = scratch.raycaster.intersectObjects(this.pickables, false);
    if (hits.length === 0) return null;
    const idx = hits[0].object.userData?.stageIndex;
    return typeof idx === 'number' ? idx : null;
  }

  public setHoveredStage(stageIndex: number | null): void {
    this.hoveredStageIndex = stageIndex;
  }

  public setActivityPhase(phaseId: ChronicleActivityPhaseId, snapPose = false): void {
    this.livingActors.setPhase(phaseId, snapPose);
  }

  public syncStateToScene(state: ChronicleSceneInputState, renderer: THREE.WebGLRenderer): void {
    this.currentState = state;
    this.applyLightingPreset(state.lightingPreset, renderer, false);
    this.livingActors.setLightingPreset(state.lightingPreset);
    if (state.activityPhase) {
      this.livingActors.setPhase(state.activityPhase, false);
    }
    if (state.cameraPreset !== this.lastCameraPreset) {
      this.setCameraPreset(state.cameraPreset, false);
    }

    // Slice Chambers 2, 3, 4 cleanly down to y = 0.94 exposing Checkpoint Core + Copper Coil + Brass Bevel Rim!
    this.sectionController.setCutaway(state.cutawayActive ? 0.94 : null, state.cutawayActive ? 3 : null);
    // Advance cutaway plane swiftly so discrete click transitions render visibly even on paced SwiftShader frames!
    this.sectionController.update(0.45, 14.0);

    const ws = state.workflowStatus;
    const activePhase = state.activityPhase ?? 'log_append';
    const hasReplayed = Object.values(state.stepStates).some((s) => s === 'replayed');
    const isRollback = ws === 'COMPENSATED' || ws === 'COMPENSATING';
    const isFaulted = ws === 'CRASHED' || !state.hashChainValid;

    let activeStageIdx = 0;
    for (const unit of this.stageUnits) {
      const st = state.stepStates[unit.stepName] ?? 'pending';
      if (st !== 'pending') activeStageIdx = unit.index;
    }
    this.livingActors.setWorkflowContext({
      workflowStatus: ws,
      activeStageIndex: activeStageIdx,
      hasReplayed,
      hashChainValid: state.hashChainValid,
    });

    let busMode = 0.0;
    let busDir = 1.0;
    let busSpeed = 1.45;
    if (isFaulted || activePhase === 'worker_crash') {
      busMode = 3.0;
      busSpeed = 2.1;
    } else if (isRollback) {
      busMode = 2.0;
      busDir = -1.0;
      busSpeed = 2.25;
    } else if (activePhase === 'event_replay') {
      busMode = 1.0;
      busSpeed = 2.2;
    } else if (hasReplayed) {
      busMode = 1.0;
      busSpeed = 1.75;
    }

    this.busRailMat.uniforms.uMode.value = busMode;
    this.busRailMat.uniforms.uDirection.value = busDir;
    this.busRailMat.uniforms.uSpeed.value = busSpeed;

    this.rollbackWaveMat.uniforms.uWaveMode.value = busMode;
    this.rollbackWaveMat.uniforms.uDirection.value = busDir;
    this.rollbackWaveMat.uniforms.uIntensity.value = isRollback
      ? 1.55
      : activePhase === 'event_replay'
        ? 1.32
        : isFaulted || activePhase === 'worker_crash'
          ? 1.08
          : 0.72;

    this.eventTapeMat.uniforms.uTampered.value = state.hashChainValid ? 0.0 : 1.0;
    this.eventTapeMat.uniforms.uTamperPos.value = state.brokenAtSeqId
      ? Math.min(0.88, Math.max(0.12, (state.brokenAtSeqId % 16) / 16))
      : 0.35;
    this.eventTapeMat.uniforms.uEventFill.value = Math.min(1.0, Math.max(0.24, state.eventCount / 20));

    const fenceMode = state.lastFencingRejected ? 2.0 : hasReplayed ? 1.0 : 0.0;
    this.idempotencyFenceMat.uniforms.uFenceMode.value = fenceMode;
    this.zombieProbeMesh.visible = state.lastFencingRejected;
    if (state.lastFencingRejected) {
      this.shockPulseClock = 0.05;
    }

    for (const unit of this.stageUnits) {
      const st = state.stepStates[unit.stepName] ?? 'pending';
      const hex = STATE_COLOR_HEX[st];
      unit.coreMat.emissive.setHex(hex);
      unit.coreMat.emissiveIntensity =
        st === 'pending' ? 0.25 : st === 'crashed' || st === 'faulted' ? 1.65 : 0.95;
      unit.haloMat.emissive.setHex(hex);
      unit.haloMat.emissiveIntensity =
        state.selectedStageIndex === unit.index ? 1.7 : st === 'pending' ? 0.35 : 1.08;
    }

    this.outboxCoreMat.emissive.setHex(
      !state.hashChainValid ? 0xef4444 : state.outboxPending > 0 ? 0xf59e0b : 0x10b981,
    );
    this.outboxCoreMat.emissiveIntensity = state.outboxPending > 0 ? 1.2 : 0.85;

    const c = this.scratchColor;
    for (let i = 0; i < this.hashBlockInstances.count; i++) {
      if (!state.hashChainValid && i >= 12) {
        c.setHex(0xef4444);
      } else if (isRollback) {
        c.setHex(0xf59e0b);
      } else {
        c.setHex(i % 3 === 0 ? 0xd9a84e : 0x10b981);
      }
      this.hashBlockInstances.setColorAt(i, c);
    }
    if (this.hashBlockInstances.instanceColor) {
      this.hashBlockInstances.instanceColor.needsUpdate = true;
    }

    for (let s = 0; s < 64; s++) {
      const isHit = s === state.activeTimerSlot % 64;
      c.setHex(isHit ? 0x10b981 : s % 8 === 0 ? 0xfbbf24 : 0x7a8594);
      this.timerTeethInstances.setColorAt(s, c);
    }
    if (this.timerTeethInstances.instanceColor) {
      this.timerTeethInstances.instanceColor.needsUpdate = true;
    }

    const descs = state.lang === 'VI' ? STAGE_DESCRIPTIONS_VI : STAGE_DESCRIPTIONS_EN;
    this.calloutAnchors = this.stageUnits.map((unit) => {
      const st = state.stepStates[unit.stepName] ?? 'pending';
      return {
        id: `stage-${unit.index}`,
        worldPos: [unit.worldX, 2.38, 0] as const,
        title: `0${unit.index + 1} ${unit.stepName}`,
        subtitle: descs[unit.index],
        badge: st.toUpperCase(),
        widthPx: 216,
        heightPx: 54,
      };
    });
  }

  private applyCameraTransform(): void {
    const cosP = Math.cos(this.orbitPitch);
    const sinP = Math.sin(this.orbitPitch);
    const sinY = Math.sin(this.orbitYaw);
    const cosY = Math.cos(this.orbitYaw);
    const camX = this.camTarget.x + this.orbitDist * cosP * sinY;
    const camY = Math.max(0.65, this.camTarget.y + this.orbitDist * sinP);
    const camZ = this.camTarget.z + this.orbitDist * cosP * cosY;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.camTarget);
    if (this.rearWallGroup) {
      const cut = computeChronicleVaultCutaway(camZ, this.cutawayScratch);
      this.rearWallGroup.visible = cut.showRearWall;
    }
  }

  public updateFrame(
    dt: number,
    elapsedSec: number,
    _scratch: StageScratchPool,
    externalCameraActive = false,
  ): void {
    if (!externalCameraActive) {
      this.orbitYaw = dampValue(this.orbitYaw, this.targetYaw, 8.0, dt);
      this.orbitPitch = dampValue(this.orbitPitch, this.targetPitch, 8.0, dt);
      this.orbitDist = dampValue(this.orbitDist, this.targetDist, 8.0, dt);
      dampVector3(this.camTarget, this.desiredCamTarget, 8.0, dt);
      this.applyCameraTransform();
    }

    this.sectionController.update(dt, 10.0);

    this.busRailMat.uniforms.uTime.value = elapsedSec;
    this.replayArcMat.uniforms.uTime.value = elapsedSec;
    this.rollbackWaveMat.uniforms.uTime.value = elapsedSec;
    this.eventTapeMat.uniforms.uTime.value = elapsedSec;
    this.idempotencyFenceMat.uniforms.uTime.value = elapsedSec;

    this.shockPulseClock = (this.shockPulseClock + dt * 0.72) % 1.0;
    this.idempotencyFenceMat.uniforms.uShockProgress.value = this.shockPulseClock;

    if (this.zombieProbeMesh.visible) {
      const recoil = Math.sin(elapsedSec * 6.5) * 0.2;
      this.zombieProbeMesh.position.x = -0.78 - Math.abs(recoil);
      this.zombieProbeMat.emissiveIntensity = 1.1 + Math.abs(Math.sin(elapsedSec * 9.0)) * 0.9;
    }

    let activeIdx = 0;
    for (const unit of this.stageUnits) {
      const st = this.currentState.stepStates[unit.stepName] ?? 'pending';
      if (st !== 'pending') activeIdx = unit.index;
      unit.gyroRing.rotation.z = elapsedSec * (st === 'crashed' ? 0.3 : 1.1) + unit.index * 0.5;
      const lift = st === 'committed' || st === 'replayed' ? 0.06 : st === 'compensated' ? -0.04 : 0;
      unit.group.position.y = unit.baseY + lift;
    }

    const railBayIdx = Math.min(4.5, Math.max(0.5, activeIdx - 0.5));
    const targetShuttleX = STAGE_START_X + railBayIdx * STAGE_SPACING;
    this.workerShuttle.position.x = dampValue(this.workerShuttle.position.x, targetShuttleX, 6.0, dt);
    this.workerShuttle.position.y = 1.28;
    this.workerShuttle.position.z = 0.64;
    this.workerBeaconOrb.rotation.y = elapsedSec * 1.4;

    const ws = this.currentState.workflowStatus;
    this.workerOrbMat.emissive.setHex(
      ws === 'CRASHED' ? 0xef4444 : ws === 'COMPENSATED' ? 0xf59e0b : 0x10b981,
    );

    this.outboxCoreGroup.rotation.y = elapsedSec * 0.75;

    const targetAngle = -(this.currentState.activeTimerSlot / 64) * Math.PI * 2;
    this.timerNeedleGroup.rotation.y = dampValue(this.timerNeedleGroup.rotation.y, targetAngle, 6.0, dt);

    // Update Wave 21C Horological Automata (Brass WAL-Recorder Arm, Chronometer Gears, Pneumatic Rail, Failover Crane, Console & Pod)
    this.livingActors.update(dt, elapsedSec);
  }

  public projectCalloutPins(viewportWidth: number, viewportHeight: number): ProjectedCalloutPin[] {
    const hoveredId = this.hoveredStageIndex !== null ? `stage-${this.hoveredStageIndex}` : null;
    const selectedId =
      this.currentState.selectedStageIndex !== null ? `stage-${this.currentState.selectedStageIndex}` : null;
    return this.calloutManager.projectVisiblePins(
      this.calloutAnchors,
      { hoveredId, selectedId },
      this.camera,
      viewportWidth,
      viewportHeight,
    );
  }

  public dispose(): void {
    this.livingActors.dispose();
    this.registry.disposeAll();
  }
}
