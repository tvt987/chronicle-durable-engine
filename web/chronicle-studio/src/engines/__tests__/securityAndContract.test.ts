import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TRANSLATIONS } from "../../i18n/translations";

const STUDIO_ROOT = process.cwd();
const REPO_ROOT = resolve(STUDIO_ROOT, "../..");
const SRC_DIR = resolve(STUDIO_ROOT, "src");

function listSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === "__tests__") continue;
      results.push(...listSourceFiles(full));
    } else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

function flattenKeys(obj: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof obj === "string") {
    out[prefix] = obj;
    return out;
  }
  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const next = prefix ? `${prefix}.${k}` : k;
      Object.assign(out, flattenKeys(v, next));
    }
  }
  return out;
}

describe("Security (OWASP CSP & SAST), i18n Parity, Zero-Emoji & Wave 11 Contract Guards", () => {
  it("enforces strict OWASP CSP in index.html preserving PGlite wasm-unsafe-eval without JS unsafe-eval or external CDNs", () => {
    const html = readFileSync(join(STUDIO_ROOT, "index.html"), "utf8");
    const cspMatch = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
    expect(cspMatch).not.toBeNull();
    const csp = cspMatch![1];

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).toContain("connect-src 'self' data: blob:");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("frame-ancestors");
    expect(html).not.toContain("fonts.googleapis.com");
  });

  it("contains zero innerHTML, dangerouslySetInnerHTML, eval, or new Function across src/", () => {
    const files = listSourceFiles(SRC_DIR);
    expect(files.length).toBeGreaterThanOrEqual(12);
    const forbidden = [
      /\.innerHTML\s*=/,
      /dangerouslySetInnerHTML/,
      /\beval\s*\(/,
      /\bnew\s+Function\s*\(/,
      /document\.write\s*\(/,
    ];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const rx of forbidden) {
        expect(rx.test(content), `SAST hit ${rx} in ${file}`).toBe(false);
      }
    }
  });

  it("uses replaceChildren() for Three.js WebGL canvas mounting in StudioStageRuntime", () => {
    const runtimeSrc = readFileSync(join(SRC_DIR, "graphics/studioStageRuntime.ts"), "utf8");
    expect(runtimeSrc).toContain("this.container.replaceChildren(canvas)");
  });

  it("contains zero UI emojis across all TypeScript/TSX source files and translations", () => {
    const emojiRx = /\p{Extended_Pictographic}/u;
    const files = listSourceFiles(SRC_DIR);
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      expect(emojiRx.test(content), `Emoji found in ${file}`).toBe(false);
    }
  });

  it("maintains 100% EN / VI bilingual translation key parity with non-empty values", () => {
    const enFlat = flattenKeys(TRANSLATIONS.EN);
    const viFlat = flattenKeys(TRANSLATIONS.VI);
    const enKeys = Object.keys(enFlat).sort();
    const viKeys = Object.keys(viFlat).sort();

    expect(enKeys.length).toBeGreaterThanOrEqual(110);
    expect(viKeys).toEqual(enKeys);

    for (const key of enKeys) {
      expect(enFlat[key].trim().length, `Empty EN translation for ${key}`).toBeGreaterThan(0);
      expect(viFlat[key].trim().length, `Empty VI translation for ${key}`).toBeGreaterThan(0);
    }
  });

  it("uses React.lazy + Suspense with single deferred workbench-deep chunk and Vite PGlite/Windows rules", () => {
    const appSrc = readFileSync(join(SRC_DIR, "App.tsx"), "utf8");
    expect(appSrc).toContain('lazy(() => import("./components/ChronicleVaultStage3D"))');
    expect(appSrc).toContain('lazy(() => import("./components/DeepWorkbench"))');
    expect(appSrc).toContain("<Suspense");
    expect(appSrc).not.toContain("backdrop-blur");

    const viteSrc = readFileSync(join(STUDIO_ROOT, "vite.config.ts"), "utf8");
    expect(viteSrc).toContain('base: "./"');
    expect(viteSrc).toContain('exclude: ["@electric-sql/pglite"]');
    expect(viteSrc).toContain('format: "es"');
    expect(viteSrc).toContain('id.split("\\\\").join("/")');
    expect(viteSrc).toContain("vendor-pglite");
    expect(viteSrc).toContain("workbench-deep");
  });

  it("ships valid OpenAPI 3.1.0 specification covering Timer Wheel and Fencing Guard APIs", () => {
    const openApiPath = join(REPO_ROOT, "openapi/openapi.yaml");
    expect(existsSync(openApiPath)).toBe(true);
    const spec = readFileSync(openApiPath, "utf8");
    expect(spec).toContain("openapi: 3.1.0");
    expect(spec).toContain("/api/v1/timers/schedule-replay:");
    expect(spec).toContain("/api/v1/cluster/fencing-guard:");
    expect(spec).toContain("STALE_FENCING_TOKEN");
  });

  it("ships ADR-001, ADR-002, ADR-003 and shared tests/golden_vectors.json", () => {
    expect(existsSync(join(REPO_ROOT, "docs/ADR-001-Durable-Execution-Outbox.md"))).toBe(true);
    expect(existsSync(join(REPO_ROOT, "docs/ADR-002-Durable-Timer-Wheel-And-Cron-Misfire.md"))).toBe(true);
    expect(existsSync(join(REPO_ROOT, "docs/ADR-003-Epoch-Fencing-Tokens-SplitBrain.md"))).toBe(true);
    expect(existsSync(join(REPO_ROOT, "tests/golden_vectors.json"))).toBe(true);
  });

  it("enforces TreatWarningsAsErrors=true across .NET 10 projects with classic ChronicleKernel.sln", () => {
    expect(existsSync(join(REPO_ROOT, "services/chronicle-kernel-dotnet/ChronicleKernel.sln"))).toBe(true);
    const coreProj = readFileSync(
      join(REPO_ROOT, "services/chronicle-kernel-dotnet/src/Chronicle.Core/Chronicle.Core.csproj"),
      "utf8",
    );
    const apiProj = readFileSync(
      join(REPO_ROOT, "services/chronicle-kernel-dotnet/src/Chronicle.Api/Chronicle.Api.csproj"),
      "utf8",
    );
    expect(coreProj).toContain("<TreatWarningsAsErrors>true</TreatWarningsAsErrors>");
    expect(apiProj).toContain("<TreatWarningsAsErrors>true</TreatWarningsAsErrors>");
    expect(apiProj).toContain("<EnableRequestDelegateGenerator>true</EnableRequestDelegateGenerator>");
  });

  it("configures hardened Dockerfile healthcheck and docker-compose.yml", () => {
    const dockerfile = readFileSync(join(REPO_ROOT, "services/chronicle-kernel-dotnet/Dockerfile"), "utf8");
    const compose = readFileSync(join(REPO_ROOT, "docker-compose.yml"), "utf8");
    expect(dockerfile).toContain("mcr.microsoft.com/dotnet/sdk:10.0");
    expect(dockerfile).toContain("HEALTHCHECK");
    expect(compose).toContain("chronicle-durable-kernel:3.0.0");
    expect(compose).toContain("/health");
  });
});
