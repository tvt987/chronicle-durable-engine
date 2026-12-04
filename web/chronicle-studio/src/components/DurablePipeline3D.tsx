import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { SAGA_STEPS, type StepVisualState, type WorkflowStatus } from "../engines/chronicleEngine";

interface DurablePipeline3DProps {
  stepStates: Record<string, StepVisualState>;
  workflowStatus: WorkflowStatus;
  outboxCount: number;
  cameraPreset: "ISO" | "TOP" | "VAULT";
  hudBadge?: string;
  paused?: boolean;
  cameraResetTick?: number;
  onTogglePause?: () => void;
}

const STATE_COLORS: Record<StepVisualState, number> = {
  pending: 0x334155,
  running: 0x38bdf8,
  committed: 0x10b981,
  replayed: 0x06b6d4,
  crashed: 0xef4444,
  faulted: 0xf43f5e,
  compensated: 0xf59e0b,
};

function disposeMaterialAndTextures(mat: THREE.Material): void {
  for (const value of Object.values(mat)) {
    if (
      value &&
      typeof value === "object" &&
      "isTexture" in value &&
      typeof (value as THREE.Texture).dispose === "function"
    ) {
      (value as THREE.Texture).dispose();
    }
  }
  mat.dispose();
}

export const DurablePipeline3D: React.FC<DurablePipeline3DProps> = ({
  stepStates,
  workflowStatus,
  outboxCount,
  cameraPreset,
  hudBadge = "3D DURABLE DAG // 6 STAGES + PGLITE OUTBOX VAULT",
  paused = false,
  cameraResetTick = 0,
  onTogglePause,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const fpsTextRef = useRef<HTMLSpanElement | null>(null);
  const stateRef = useRef({ stepStates, workflowStatus, outboxCount, cameraPreset, paused, cameraResetTick });
  stateRef.current = { stepStates, workflowStatus, outboxCount, cameraPreset, paused, cameraResetTick };
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 340);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x080a0d, 0.032);

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 800) / (container.clientHeight || 340),
      0.1,
      120
    );
    camera.position.set(0, 5.4, 11.2);
    camera.lookAt(0, 0.2, 0);

    // Architectural studio lighting
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.55));
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.8);
    keyLight.position.set(6, 11, 8);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0xf59e0b, 3.2, 24);
    rimLight.position.set(-7, 4, -5);
    scene.add(rimLight);
    const vaultLight = new THREE.PointLight(0x10b981, 2.8, 18);
    vaultLight.position.set(6, 2.5, 4);
    scene.add(vaultLight);

    // Technical blueprint floor grid
    const grid = new THREE.GridHelper(26, 26, 0x263244, 0x151b24);
    grid.position.y = -1.25;
    scene.add(grid);

    // 6 Saga Stage Monoliths
    const spacing = 2.35;
    const startX = -((SAGA_STEPS.length - 1) * spacing) / 2;
    const monolithMats: THREE.MeshStandardMaterial[] = [];
    const ringMats: THREE.MeshBasicMaterial[] = [];
    const monolithMeshes: THREE.Mesh[] = [];

    SAGA_STEPS.forEach((_, idx) => {
      const x = startX + idx * spacing;
      const mat = new THREE.MeshStandardMaterial({
        color: 0x161b22,
        emissive: 0x334155,
        emissiveIntensity: 0.35,
        metalness: 0.72,
        roughness: 0.24,
      });
      monolithMats.push(mat);

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.8, 1.32), mat);
      mesh.position.set(x, -0.25, 0);
      scene.add(mesh);
      monolithMeshes.push(mesh);

      // Crown wireframe frame (dispose temporary BoxGeometry immediately)
      const edgeSourceGeo = new THREE.BoxGeometry(1.36, 1.84, 1.36);
      const edgeGeo = new THREE.EdgesGeometry(edgeSourceGeo);
      edgeSourceGeo.dispose();
      const edges = new THREE.LineSegments(
        edgeGeo,
        new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.65 })
      );
      edges.position.copy(mesh.position);
      scene.add(edges);

      // Status halo ring
      const rMat = new THREE.MeshBasicMaterial({ color: 0x334155, side: THREE.DoubleSide });
      ringMats.push(rMat);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 0.9, 32), rMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, -1.2, 0);
      scene.add(ring);

      // Conduit beam to next node
      if (idx < SAGA_STEPS.length - 1) {
        const conduit = new THREE.Mesh(
          new THREE.CylinderGeometry(0.055, 0.055, spacing - 1.32, 12),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.2 })
        );
        conduit.rotation.z = Math.PI / 2;
        conduit.position.set(x + spacing / 2, -0.25, 0);
        scene.add(conduit);
      }
    });

    // Postgres / Transactional Outbox Vault Cylinder beneath step 5 (PublishOutbox)
    const vaultX = startX + 4 * spacing;
    const vaultMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x10b981,
      emissiveIntensity: 0.4,
      metalness: 0.65,
      roughness: 0.28,
    });
    const vaultMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.72, 24), vaultMat);
    vaultMesh.position.set(vaultX, -0.9, 2.35);
    scene.add(vaultMesh);

    const pipeToVault = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 2.2, 10),
      new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.7 })
    );
    pipeToVault.rotation.x = Math.PI / 2;
    pipeToVault.position.set(vaultX, -0.85, 1.18);
    scene.add(pipeToVault);

    // Floating Worker Core Orb + Packet Stream Particles
    const workerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.4,
      metalness: 0.4,
      roughness: 0.15,
    });
    const workerOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), workerMat);
    workerOrb.position.set(startX, 1.35, 0);
    scene.add(workerOrb);

    const pulseCount = 24;
    const pulseGeo = new THREE.SphereGeometry(0.085, 10, 10);
    const pulseMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    const pulses: THREE.Mesh[] = [];
    for (let i = 0; i < pulseCount; i++) {
      const p = new THREE.Mesh(pulseGeo, pulseMat);
      p.position.set(startX, -0.25, 0);
      scene.add(p);
      pulses.push(p);
    }

    let rafId = 0;
    let disposed = false;
    let isTabVisible = !document.hidden;
    let isInViewport = true;
    let lastTime = performance.now();
    let elapsed = 0;
    let lastResetTick = stateRef.current.cameraResetTick;
    let fpsWindowStart = lastTime;
    let fpsFrameCount = 0;

    const reducedMotionQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    let reducedMotion = reducedMotionQuery?.matches ?? false;
    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    reducedMotionQuery?.addEventListener?.("change", onMotionChange);

    const targetCamPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3(0, -0.1, 0.25);
    const currentLook = new THREE.Vector3(0, 0.2, 0);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 340;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    const animate = () => {
      if (disposed || !isTabVisible || !isInViewport) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(animate);

      const now = performance.now();
      const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.05);
      lastTime = now;

      const {
        stepStates: ss,
        workflowStatus: ws,
        outboxCount: ob,
        cameraPreset: cp,
        paused: isPaused,
        cameraResetTick: resetTick,
      } = stateRef.current;

      if (resetTick !== lastResetTick) {
        lastResetTick = resetTick;
        elapsed = 0;
      }

      const simDt = isPaused || reducedMotion ? 0 : dt;
      elapsed += simDt;
      const t = elapsed;

      // Frame-rate independent smooth exponential camera lerp
      const camAlpha = 1 - Math.exp(-5.5 * dt);
      if (cp === "TOP") {
        targetCamPos.set(0, 11.5, 2.2);
        targetLook.set(0, -0.2, 0.3);
      } else if (cp === "VAULT") {
        targetCamPos.set(vaultX + 1.8, 3.2, 6.2);
        targetLook.set(vaultX - 0.5, -0.5, 1.3);
      } else {
        targetCamPos.set(reducedMotion ? 0 : Math.sin(t * 0.18) * 1.4, 5.1, 10.8);
        targetLook.set(0, -0.1, 0.25);
      }
      camera.position.lerp(targetCamPos, camAlpha);
      currentLook.lerp(targetLook, camAlpha);
      camera.lookAt(currentLook);

      let activeIdx = 0;
      SAGA_STEPS.forEach((stepName, idx) => {
        const st = ss[stepName] ?? "pending";
        const col = STATE_COLORS[st];
        monolithMats[idx].emissive.setHex(col);
        monolithMats[idx].emissiveIntensity =
          st === "pending" ? 0.18 : st === "crashed" || st === "faulted" ? 1.25 : 0.65;
        ringMats[idx].color.setHex(col);
        const lift = st === "committed" || st === "replayed" ? 0.14 : st === "compensated" ? -0.1 : 0;
        const bob = reducedMotion ? 0 : Math.sin(t * 2.2 + idx * 0.7) * 0.04;
        monolithMeshes[idx].position.y = -0.25 + lift + bob;
        if (st !== "pending") activeIdx = idx;
      });

      // Worker orb tracks active step with frame-rate independent damping
      const orbAlpha = 1 - Math.exp(-7.0 * dt);
      const targetOrbX = startX + activeIdx * spacing;
      workerOrb.position.x += (targetOrbX - workerOrb.position.x) * orbAlpha;
      workerOrb.position.y = 1.4 + (reducedMotion ? 0 : Math.sin(t * 3.1) * 0.14);
      workerOrb.rotation.y = t * 1.4;
      workerOrb.rotation.x = t * 0.8;

      if (ws === "CRASHED") {
        workerMat.emissive.setHex(0xef4444);
        workerOrb.scale.setScalar(reducedMotion ? 1.0 : 0.75 + Math.abs(Math.sin(t * 14)) * 0.45);
        pulseMat.color.setHex(0xef4444);
      } else if (ws === "COMPENSATED" || ws === "COMPENSATING") {
        workerMat.emissive.setHex(0xf59e0b);
        workerOrb.scale.setScalar(1.0);
        pulseMat.color.setHex(0xf59e0b);
      } else if (ws === "COMPLETED") {
        workerMat.emissive.setHex(0x10b981);
        workerOrb.scale.setScalar(1.05);
        pulseMat.color.setHex(0x10b981);
      } else {
        workerMat.emissive.setHex(0x38bdf8);
        workerOrb.scale.setScalar(1.0);
        pulseMat.color.setHex(0x06b6d4);
      }

      // Vault pulse intensity scales with Outbox messages
      vaultMat.emissiveIntensity = ob > 0 ? 0.55 + (reducedMotion ? 0.15 : Math.sin(t * 4) * 0.25) : 0.2;
      vaultMesh.rotation.y = t * 0.5;

      // Data pulses flow forward on commit/replay or REVERSE on LIFO compensation
      const totalSpan = (SAGA_STEPS.length - 1) * spacing;
      const reverse = ws === "COMPENSATED" || ws === "COMPENSATING";
      pulses.forEach((p, idx) => {
        const frac = (((t * 0.35 + idx / pulseCount) % 1) + 1) % 1;
        const dirFrac = reverse ? 1 - frac : frac;
        p.position.x = startX + dirFrac * totalSpan;
        p.position.y = -0.25 + Math.sin(dirFrac * Math.PI * 6 + t * 3) * 0.08;
        p.position.z = (idx % 3 === 0 ? 0.22 : -0.22) * Math.sin(t + idx);
        p.visible = ws !== "IDLE";
      });

      renderer.render(scene, camera);

      // Throttled 500ms FPS / Frame-Time telemetry pill update (zero 60Hz React re-renders)
      fpsFrameCount += 1;
      const windowMs = now - fpsWindowStart;
      if (windowMs >= 500) {
        const fps = Math.round((fpsFrameCount * 1000) / windowMs);
        const frameMs = windowMs / Math.max(1, fpsFrameCount);
        if (fpsTextRef.current) {
          fpsTextRef.current.textContent = isPaused
            ? `PAUSED | ${frameMs.toFixed(1)} ms`
            : `${fps} FPS | ${frameMs.toFixed(1)} ms`;
        }
        fpsWindowStart = now;
        fpsFrameCount = 0;
      }
    };

    const syncLoopState = () => {
      const shouldRun = isTabVisible && isInViewport && !disposed;
      if (shouldRun && !rafId) {
        lastTime = performance.now();
        fpsWindowStart = lastTime;
        fpsFrameCount = 0;
        rafId = requestAnimationFrame(animate);
      } else if (!shouldRun && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
      syncLoopState();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          isInViewport = entry.isIntersecting;
          syncLoopState();
        },
        { threshold: 0.05 }
      );
      observer.observe(container);
    }

    syncLoopState();

    return () => {
      disposed = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      document.removeEventListener("visibilitychange", onVisibilityChange);
      observer?.disconnect();
      window.removeEventListener("resize", onResize);
      reducedMotionQuery?.removeEventListener?.("change", onMotionChange);
      scene.traverse((obj) => {
        const renderable = obj as THREE.Mesh | THREE.Line | THREE.Points;
        if (renderable.geometry && typeof renderable.geometry.dispose === "function") {
          renderable.geometry.dispose();
        }
        const mat = renderable.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) {
          mat.forEach(disposeMaterialAndTextures);
        } else if (mat) {
          disposeMaterialAndTextures(mat);
        }
      });
      scene.clear();
      renderer.dispose();
    };
  }, []);

  if (webglFailed) {
    return (
      <div className="flex h-[320px] items-center justify-center border border-white/10 bg-[#0D1117] font-mono text-xs text-slate-400">
        [3D STAGE FALLBACK] SAGA TOPOLOGY: {SAGA_STEPS.join(" -> ")} | STATUS: {workflowStatus}
      </div>
    );
  }

  return (
    <div className="relative h-[320px] w-full overflow-hidden border border-white/10 bg-[#080A0D]">
      <div ref={hostRef} className="h-full w-full" />
      <div className="pointer-events-none absolute left-3 right-3 top-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider">
        <div className="flex flex-wrap gap-2">
          <span className="border border-white/15 bg-[#080A0D]/85 px-2 py-1 text-slate-300">
            {hudBadge}
          </span>
          <span className="border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-amber-300">
            STATUS: {workflowStatus}
          </span>
        </div>
        <button
          type="button"
          onClick={onTogglePause}
          data-testid="fps-telemetry-pill"
          title="Toggle 3D Stage (Space)"
          className={`pointer-events-auto inline-flex items-center gap-1.5 border px-2 py-1 backdrop-blur-sm studio-transition ${
            paused
              ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
              : "border-emerald-500/35 bg-[#080A0D]/85 text-emerald-300 hover:border-emerald-400/70"
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${paused ? "bg-amber-400" : "bg-emerald-400"}`} />
          <span ref={fpsTextRef}>{paused ? "PAUSED | 0.0 ms" : "60 FPS | 16.7 ms"}</span>
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-2 left-3 right-3 grid grid-cols-3 gap-1 font-mono text-[9px] text-slate-400 sm:grid-cols-6">
        {SAGA_STEPS.map((s, idx) => {
          const st = stepStates[s] ?? "pending";
          return (
            <div key={s} className="truncate border border-white/10 bg-[#080A0D]/80 px-1.5 py-1 text-center">
              <span className="text-slate-500">0{idx + 1} </span>
              <span className={st === "committed" ? "text-emerald-400" : st === "replayed" ? "text-cyan-400" : st === "crashed" || st === "faulted" ? "text-rose-400" : st === "compensated" ? "text-amber-400" : "text-slate-300"}>
                {s}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default DurablePipeline3D;
