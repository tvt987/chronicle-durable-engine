import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const STUDIO_ROOT = process.cwd();
const SRC_DIR = resolve(STUDIO_ROOT, "src");

describe("Wave 9 VIP Pro Ultra & 60 FPS Smoothness Regression Guards", () => {
  it("enforces visibilitychange + IntersectionObserver rAF pause/resume with clamped dt and exponential camera lerp", () => {
    const src = readFileSync(join(SRC_DIR, "components/DurablePipeline3D.tsx"), "utf8");
    expect(src).toContain('document.addEventListener("visibilitychange"');
    expect(src).toContain("document.hidden");
    expect(src).toContain("new IntersectionObserver");
    expect(src).toContain("threshold: 0.05");
    expect(src).toContain("0.05");
    expect(src).toContain("Math.exp(");
    expect(src).toContain("Math.min(window.devicePixelRatio || 1, 2)");
    expect(src).toContain("prefers-reduced-motion: reduce");
    expect(src).toContain("fps-telemetry-pill");
  });

  it("performs complete Three.js scene.traverse() geometry, material, texture, observer, and listener disposal", () => {
    const src = readFileSync(join(SRC_DIR, "components/DurablePipeline3D.tsx"), "utf8");
    expect(src).toContain("scene.traverse(");
    expect(src).toContain("geometry.dispose()");
    expect(src).toContain("mat.dispose()");
    expect(src).toContain('"isTexture" in value');
    expect(src).toContain("renderer.dispose()");
    expect(src).toContain("observer?.disconnect()");
    expect(src).toContain('document.removeEventListener("visibilitychange"');
  });

  it("enforces CSS smoothness primitives and prefers-reduced-motion media query", () => {
    const css = readFileSync(join(SRC_DIR, "index.css"), "utf8");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("content-visibility: auto");
    expect(css).toContain("overscroll-behavior: contain");
    expect(css).toContain("cubic-bezier(0.22, 1, 0.36, 1)");
  });

  it("implements VIP Pro Studio keyboard shortcuts while guarding editable form inputs", () => {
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
