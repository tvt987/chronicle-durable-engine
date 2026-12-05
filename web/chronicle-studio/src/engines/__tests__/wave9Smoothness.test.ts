import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const STUDIO_ROOT = process.cwd();
const SRC_DIR = resolve(STUDIO_ROOT, "src");

describe("Wave 9 & Wave 11 Field-Hardening Rules (1-14) Regression Guards", () => {
  it("enforces visibilitychange + IntersectionObserver rAF pause/resume, clamped dt, preserveDrawingBuffer:false & WebGL2 fenceSync", () => {
    const runtimeSrc = readFileSync(join(SRC_DIR, "graphics/studioStageRuntime.ts"), "utf8");
    expect(runtimeSrc).toContain("document.addEventListener('visibilitychange'");
    expect(runtimeSrc).toContain("document.hidden");
    expect(runtimeSrc).toContain("new IntersectionObserver");
    expect(runtimeSrc).toContain("threshold: 0.05");
    expect(runtimeSrc).toContain("preserveDrawingBuffer: false");
    expect(runtimeSrc).toContain("shadowMap.autoUpdate = this.activeTier === 'high-gpu'");
    expect(runtimeSrc).toContain("gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)");
    expect(runtimeSrc).toContain("gl.getSyncParameter(this.pendingSync, gl.SYNC_STATUS)");
    expect(runtimeSrc).toContain("this.warmupSkipRemaining > 0");
    expect(runtimeSrc).toContain("Math.min(60,");
    expect(runtimeSrc).toContain("heroLineOfSightClear");
  });

  it("performs complete Three.js scene.traverse() geometry, material, texture, observer, and listener disposal", () => {
    const runtimeSrc = readFileSync(join(SRC_DIR, "graphics/studioStageRuntime.ts"), "utf8");
    expect(runtimeSrc).toContain("this.scene.traverse(");
    expect(runtimeSrc).toContain("obj.geometry?.dispose()");
    expect(runtimeSrc).toContain("mat.dispose()");
    expect(runtimeSrc).toContain("tex.dispose()");
    expect(runtimeSrc).toContain("this.renderer.dispose()");
    expect(runtimeSrc).toContain("this.intersectionObserver?.disconnect()");
    expect(runtimeSrc).toContain("document.removeEventListener('visibilitychange'");
  });

  it("enforces Rule 12 anti-scroll-trap CSS (overflow-x: clip only, zero html/body overscroll-behavior: contain, zero global smooth scroll)", () => {
    const css = readFileSync(join(SRC_DIR, "index.css"), "utf8");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("overflow-x: clip");
    expect(css).toContain(".scroll-contain");
    expect(css).toContain("content-visibility: auto");
    expect(css).not.toMatch(/html[^{]*\{[^}]*overscroll-behavior\s*:\s*contain/i);
    expect(css).not.toMatch(/body[^{]*\{[^}]*overscroll-behavior\s*:\s*contain/i);
    expect(css).not.toMatch(/html[^{]*\{[^}]*scroll-behavior\s*:\s*smooth/i);
  });

  it("enforces Rule 11 & Rule 12 on 3D canvas: zero backdrop-blur, bare wheel native scroll, Ctrl/Meta/Alt+Wheel zoom", () => {
    const stageSrc = readFileSync(join(SRC_DIR, "components/ChronicleVaultStage3D.tsx"), "utf8");
    expect(stageSrc).not.toContain("backdrop-blur");
    expect(stageSrc).toContain("if (e.ctrlKey || e.metaKey || e.altKey)");
    expect(stageSrc).toContain("fps-telemetry-pill");
    expect(stageSrc).toContain("lighting-${opt.id}");
    expect(stageSrc).toContain("id: 'daylight'");
    expect(stageSrc).toContain("cutaway-toggle-btn");
  });

  it("wires >= 5 distinct custom GLSL shaders and 3 pre-baked PMREM IBL environments with zero PointLights", () => {
    const sceneSrc = readFileSync(join(SRC_DIR, "graphics/chronicleVaultScene.ts"), "utf8");
    expect(sceneSrc).toContain("AtelierSoftboxPMREM");
    expect(sceneSrc).toContain("ClinicalDaylightPMREM");
    expect(sceneSrc).toContain("ObsidianLabPMREM");
    expect(sceneSrc).toContain("createSectionCutawayMaterial");
    expect(sceneSrc).toContain("createPacketStreamBusMaterial");
    expect(sceneSrc).toContain("createSagaRollbackWaveMaterial");
    expect(sceneSrc).toContain("createEventTapeSpineMaterial");
    expect(sceneSrc).toContain("createIdempotencyFenceMaterial");
    expect(sceneSrc).not.toContain("new THREE.PointLight");
  });

  it("implements Studio keyboard shortcuts while guarding editable form inputs", () => {
    const appSrc = readFileSync(join(SRC_DIR, "App.tsx"), "utf8");
    expect(appSrc).toContain('window.addEventListener("keydown"');
    expect(appSrc).toContain('target.tagName === "INPUT"');
    expect(appSrc).toContain('target.tagName === "TEXTAREA"');
    expect(appSrc).toContain('target.tagName === "SELECT"');
    expect(appSrc).toContain("target.isContentEditable");
    expect(appSrc).toContain('e.code === "Space"');
    expect(appSrc).toContain('e.key === "?"');
    expect(appSrc).toContain("shortcut-legend-pill");
  });
});
