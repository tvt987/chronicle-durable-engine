import { describe, expect, it } from "vitest";
import { PROJECT_DOCS, parseMarkdownDocument } from "../ProjectDocsDrawer";

const EMOJI_OR_DINGBAT_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]|\p{Extended_Pictographic}/u;
const RAW_HTML_INJECTION_RX = /<(?:script|iframe|object|embed|style|img|svg|div|span)\b|javascript:|on(?:error|load|click)\s*=/i;

describe("Wave 18 ProjectDocsDrawer & 4 Standalone Markdown Dossiers", () => {
  it("loads all 4 standalone markdown docs with distinct filenames and substantial grounded content", () => {
    expect(PROJECT_DOCS).toHaveLength(4);
    expect(PROJECT_DOCS.map((d) => d.filename)).toEqual([
      "docs/01-project-overview.md",
      "docs/02-user-guide.md",
      "docs/03-tech-architecture.md",
      "docs/04-engineering-skills.md",
    ]);

    for (const doc of PROJECT_DOCS) {
      expect(doc.markdown.trim().length, `${doc.filename} should be rich and non-empty`).toBeGreaterThan(3000);
      expect(doc.tabLabelVi.trim().length).toBeGreaterThan(0);
      expect(doc.tabLabelEn.trim().length).toBeGreaterThan(0);
    }
  });

  it("grounds all 4 dossiers in real chronicle-durable-engine architecture, engines, and Living World actors", () => {
    const [overview, guide, arch, skills] = PROJECT_DOCS.map((d) => d.markdown);

    // 01 Overview
    expect(overview).toContain("CHRONICLE v3.0");
    expect(overview).toContain("DurableSagaEngine");
    expect(overview).toContain("409 STALE_FENCING_TOKEN");
    expect(overview).toContain("LivingChronicleActors");
    expect(overview).toContain("PGlite");

    // 02 User Guide
    expect(guide).toContain("WF-BOOT-DEMO");
    expect(guide).toContain("Log Append");
    expect(guide).toContain("Worker Crash");
    expect(guide).toContain("Event Replay");
    expect(guide).toContain("Zero-Loss OK");
    expect(guide).toContain("SectionCutawayGLSL");
    expect(guide).toContain("EXPLAIN ANALYZE");

    // 03 Tech Architecture
    expect(arch).toContain("19.1.0");
    expect(arch).toContain("0.176.0");
    expect(arch).toContain("@electric-sql/pglite");
    expect(arch).toContain("0 `THREE.PointLight`");
    expect(arch).toContain("gl.fenceSync");
    expect(arch).toContain("tvt:pause-bg-webgl");
    expect(arch).toContain("wasm-unsafe-eval");

    // 04 Engineering Skills
    expect(skills).toContain("Solution Architect");
    expect(skills).toContain("IsAotCompatible");
    expect(skills).toContain("golden_vectors.json");
    expect(skills).toContain("DisposableRegistry");
    expect(skills).toContain("ChronicleActivityDirector");
  });

  it("contains zero forbidden UI emojis, dingbats, or raw HTML injection patterns across all 4 docs", () => {
    for (const doc of PROJECT_DOCS) {
      expect(EMOJI_OR_DINGBAT_RX.test(doc.markdown), `Emoji/dingbat in ${doc.filename}`).toBe(false);
      expect(EMOJI_OR_DINGBAT_RX.test(doc.tabLabelVi), `Emoji/dingbat in VI label ${doc.id}`).toBe(false);
      expect(EMOJI_OR_DINGBAT_RX.test(doc.tabLabelEn), `Emoji/dingbat in EN label ${doc.id}`).toBe(false);
      expect(RAW_HTML_INJECTION_RX.test(doc.markdown), `Raw HTML/JS pattern in ${doc.filename}`).toBe(false);
    }
  });

  it("parses headings, section jump anchors, tables, lists, blockquotes, and code blocks cleanly", () => {
    for (const doc of PROJECT_DOCS) {
      const parsed = parseMarkdownDocument(doc.markdown);
      expect(parsed.blocks.length).toBeGreaterThan(10);
      expect(parsed.sections.length).toBeGreaterThanOrEqual(3);
      expect(parsed.blocks.some((b) => b.type === "heading" && b.level === 1)).toBe(true);
      expect(parsed.blocks.some((b) => b.type === "table")).toBe(true);
      expect(parsed.blocks.some((b) => b.type === "ul" || b.type === "ol")).toBe(true);
    }

    // Verify 03 Tech Architecture also parses fenced code blocks cleanly
    const archParsed = parseMarkdownDocument(PROJECT_DOCS[2].markdown);
    expect(archParsed.blocks.some((b) => b.type === "code")).toBe(true);
  });
});
