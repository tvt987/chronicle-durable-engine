import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Check, Copy, FileText, Hash, X } from "lucide-react";
import overviewDoc from "../../docs/01-project-overview.md?raw";
import userGuideDoc from "../../docs/02-user-guide.md?raw";
import techArchDoc from "../../docs/03-tech-architecture.md?raw";
import skillsDoc from "../../docs/04-engineering-skills.md?raw";
import type { LightingPreset } from "../graphics/chronicleVaultScene";
import type { Lang } from "../i18n/translations";

export interface ProjectDocEntry {
  readonly id: string;
  readonly filename: string;
  readonly tabLabelVi: string;
  readonly tabLabelEn: string;
  readonly shortCode: string;
  readonly markdown: string;
}

export const PROJECT_DOCS: readonly ProjectDocEntry[] = [
  {
    id: "overview",
    filename: "docs/01-project-overview.md",
    tabLabelVi: "01 Tổng Quan",
    tabLabelEn: "01 Overview",
    shortCode: "01",
    markdown: overviewDoc,
  },
  {
    id: "user-guide",
    filename: "docs/02-user-guide.md",
    tabLabelVi: "02 Hướng Dẫn",
    tabLabelEn: "02 User Guide",
    shortCode: "02",
    markdown: userGuideDoc,
  },
  {
    id: "tech-architecture",
    filename: "docs/03-tech-architecture.md",
    tabLabelVi: "03 Công Nghệ",
    tabLabelEn: "03 Tech Stack",
    shortCode: "03",
    markdown: techArchDoc,
  },
  {
    id: "engineering-skills",
    filename: "docs/04-engineering-skills.md",
    tabLabelVi: "04 Kỹ Năng",
    tabLabelEn: "04 Skills",
    shortCode: "04",
    markdown: skillsDoc,
  },
] as const;

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string; slug: string }
  | { type: "paragraph"; text: string }
  | { type: "blockquote"; lines: string[] }
  | { type: "code"; lang: string; content: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "hr" };

export interface ParsedMarkdownDocument {
  readonly blocks: MarkdownBlock[];
  readonly sections: readonly { level: 2 | 3; text: string; slug: string }[];
}

function slugifyHeading(text: string, index: number): string {
  const base = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base ? `doc-sec-${base}-${index}` : `doc-sec-${index}`;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") || !trimmed.includes("-")) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function parseMarkdownDocument(raw: string): ParsedMarkdownDocument {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  const sections: { level: 2 | 3; text: string; slug: string }[] = [];
  let i = 0;
  let headingSeq = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code", lang, content: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      const text = headingMatch[2].trim();
      const slug = slugifyHeading(text, headingSeq++);
      blocks.push({ type: "heading", level, text, slug });
      if (level === 2 || level === 3) {
        const cleanTocText = text
          .replace(/`([^`]+)`/g, "$1")
          .replace(/\*\*([^*]+)\*\*/g, "$1");
        sections.push({ level, text: cleanTocText, slug });
      }
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "blockquote", lines: quoteLines });
      continue;
    }

    // GFM Table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes("|")) break;
        rows.push(splitTableRow(rowLine));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    // Paragraph (coalesce consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith("```") ||
        next.startsWith("#") ||
        next.startsWith(">") ||
        /^[-*+]\s+/.test(next) ||
        /^\d+\.\s+/.test(next) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(next) ||
        (next.includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    blocks.push({ type: "paragraph", text: paraLines.join(" ") });
  }

  return { blocks, sections };
}

function isSafeHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed);
}

function renderInlineNodes(
  text: string,
  codeClass: string,
  linkClass: string,
  strongClass: string,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRx = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null = tokenRx.exec(text);
  let keySeq = 0;

  while (match !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      const inner = token.slice(2, -2);
      nodes.push(
        <strong key={`b-${keySeq++}`} className={strongClass}>
          {renderInlineNodes(inner, codeClass, linkClass, strongClass)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code key={`c-${keySeq++}`} className={codeClass}>
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
        nodes.push(
          <a
            key={`a-${keySeq++}`}
            href={linkMatch[2].trim()}
            target="_blank"
            rel="noreferrer noopener"
            className={linkClass}
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={`i-${keySeq++}`} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      nodes.push(token);
    }

    lastIdx = match.index + token.length;
    match = tokenRx.exec(text);
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

export interface ProjectDocsDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly lang: Lang;
  readonly lightingPreset: LightingPreset;
}

export const ProjectDocsDrawer: React.FC<ProjectDocsDrawerProps> = ({
  open,
  onClose,
  lang,
  lightingPreset,
}) => {
  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const [copiedDoc, setCopiedDoc] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  const activeDoc = PROJECT_DOCS[activeTabIdx] ?? PROJECT_DOCS[0];
  const parsedDoc = useMemo(() => parseMarkdownDocument(activeDoc.markdown), [activeDoc.markdown]);

  // Pause background Three.js WebGL loop while reading so GPU usage drops to 0%
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (open) {
      wasOpenRef.current = true;
      window.dispatchEvent(
        new CustomEvent("tvt:pause-bg-webgl", { detail: { paused: true } }),
      );
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      window.dispatchEvent(
        new CustomEvent("tvt:pause-bg-webgl", { detail: { paused: false } }),
      );
    }
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        window.dispatchEvent(
          new CustomEvent("tvt:pause-bg-webgl", { detail: { paused: false } }),
        );
      }
    };
  }, [open]);

  // Close cleanly on Escape key
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  // Reset scroll top when switching tabs
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
    setCopiedDoc(false);
  }, [activeTabIdx, open]);

  const handleCopyMarkdown = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(activeDoc.markdown);
    } catch {
      /* noop in non-clipboard environments */
    }
    setCopiedDoc(true);
    setTimeout(() => setCopiedDoc(false), 1800);
  }, [activeDoc.markdown]);

  const handleJumpToSection = useCallback((slug: string) => {
    const host = scrollContainerRef.current;
    if (!host) return;
    const target = host.querySelector(`[data-doc-section="${slug}"]`) as HTMLElement | null;
    if (target) {
      target.scrollIntoView({ behavior: "auto", block: "start" });
    }
  }, []);

  if (!open || typeof document === "undefined") {
    return null;
  }

  const isDaylight = lightingPreset === "daylight";
  const panelClass = isDaylight
    ? "border-[#bfb29b] bg-[#f8f5ee] text-[#1f1a15]"
    : "border-[#c8a05a]/45 bg-[#16120f] text-[#f2ebe0]";
  const headerBarClass = isDaylight
    ? "border-[#cfc3ae] bg-[#efe9dc]"
    : "border-[#c8a05a]/25 bg-[#1c1612]";
  const sidebarClass = isDaylight
    ? "border-[#cfc3ae] bg-[#f2ece0]"
    : "border-[#c8a05a]/20 bg-[#120e0c]";
  const mutedClass = isDaylight ? "text-[#5b5045]" : "text-[#aba08e]";
  const accentTextClass = isDaylight ? "text-[#6e4c0e]" : "text-[#d4ae64]";
  const strongClass = isDaylight ? "font-bold text-[#14100d]" : "font-bold text-[#fff7e8]";
  const inlineCodeClass = isDaylight
    ? "border border-[#cfc3ae] bg-[#e9e1d2] px-1 py-0.5 font-mono text-[11px] text-[#5c3e08]"
    : "border border-[#c8a05a]/25 bg-[#241d17] px-1 py-0.5 font-mono text-[11px] text-[#e8c67c]";
  const codeBlockClass = isDaylight
    ? "border border-[#cfc3ae] bg-[#efe9dc] text-[#211b15]"
    : "border border-[#c8a05a]/25 bg-[#0e0b09] text-[#e7decb]";
  const quoteClass = isDaylight
    ? "border-l-2 border-[#8c641c] bg-[#efe9dc] text-[#3a3026]"
    : "border-l-2 border-[#c89e52] bg-[#1e1813] text-[#e2d6c3]";
  const tableHeaderClass = isDaylight
    ? "bg-[#e7dfd0] text-[#5c3e08]"
    : "bg-[#211a15] text-[#d4ae64]";
  const tableBorderClass = isDaylight ? "border-[#cfc3ae]" : "border-[#c8a05a]/25";
  const linkClass = isDaylight
    ? "text-[#6e4c0e] underline decoration-[#8c641c]/50 hover:text-[#4a3106]"
    : "text-[#d4ae64] underline decoration-[#c89e52]/50 hover:text-[#f1cf88]";

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === "VI" ? "Tài Liệu Kỹ Thuật Chronicle" : "Chronicle Technical Documentation"}
      data-testid="project-docs-drawer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className={`flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden border shadow-2xl ${panelClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Dossier Header */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${headerBarClass}`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center border border-[#c89e52] bg-[#c89e52]/15">
              <BookOpen className={`h-3.5 w-3.5 ${accentTextClass}`} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider sm:text-sm">
                  {lang === "VI"
                    ? "CHRONICLE // HỒ SƠ KỸ THUẬT & HƯỚNG DẪN"
                    : "CHRONICLE // TECHNICAL DOSSIER & GUIDE"}
                </h2>
                <span
                  className={`hidden border px-1.5 py-0.5 font-mono text-[10px] sm:inline ${tableBorderClass} ${mutedClass}`}
                >
                  {activeDoc.filename}
                </span>
              </div>
              <p className={`font-mono text-[10px] ${mutedClass}`}>
                {lang === "VI"
                  ? "4 tài liệu Markdown độc lập · WebGL nền đã tạm dừng (0% GPU)"
                  : "4 standalone Markdown dossiers · Background WebGL paused (0% GPU)"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 font-mono text-[10px]">
            <button
              type="button"
              data-testid="project-docs-copy-btn"
              onClick={handleCopyMarkdown}
              className={`inline-flex items-center gap-1 border px-2.5 py-1.5 font-semibold transition-colors ${tableBorderClass} hover:border-[#c89e52]`}
            >
              {copiedDoc ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>
                {copiedDoc
                  ? lang === "VI"
                    ? "Đã Sao Chép"
                    : "Copied"
                  : lang === "VI"
                    ? "Sao Chép MD"
                    : "Copy Markdown"}
              </span>
            </button>

            <button
              type="button"
              data-testid="project-docs-close-btn"
              onClick={onClose}
              aria-label={lang === "VI" ? "Đóng tài liệu" : "Close documentation"}
              className={`inline-flex items-center gap-1 border px-2.5 py-1.5 font-semibold transition-colors ${tableBorderClass} hover:border-[#c89e52]`}
            >
              <X className="h-3.5 w-3.5" />
              <span>Esc</span>
            </button>
          </div>
        </div>

        {/* 4 Standalone Document Tabs */}
        <div
          role="tablist"
          aria-label={lang === "VI" ? "Danh mục tài liệu" : "Documentation tabs"}
          className={`flex flex-wrap gap-1.5 border-b px-4 py-2 font-mono text-[11px] ${headerBarClass}`}
        >
          {PROJECT_DOCS.map((doc, idx) => {
            const isActive = idx === activeTabIdx;
            return (
              <button
                key={doc.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`project-docs-tab-${idx}`}
                onClick={() => setActiveTabIdx(idx)}
                className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 font-semibold transition-colors ${
                  isActive
                    ? "border-[#c89e52] bg-[#c89e52] text-[#14100d]"
                    : `${tableBorderClass} ${mutedClass} hover:border-[#c89e52] hover:text-current`
                }`}
              >
                <FileText className="h-3 w-3 shrink-0" />
                <span>{lang === "VI" ? doc.tabLabelVi : doc.tabLabelEn}</span>
              </button>
            );
          })}
        </div>

        {/* Main Body: Quick Section Jump Sidebar + Scrollable Pure-JSX Markdown Reader */}
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* Quick Section Jump TOC */}
          <aside
            aria-label={lang === "VI" ? "Mục lục nhanh" : "Quick section jump"}
            className={`scroll-contain shrink-0 border-b p-3 lg:w-64 lg:overflow-y-auto lg:border-b-0 lg:border-r ${sidebarClass}`}
          >
            <div
              className={`mb-2 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider ${accentTextClass}`}
            >
              <Hash className="h-3 w-3" />
              <span>{lang === "VI" ? "Nhảy Nhanh Mục" : "Quick Section Jump"}</span>
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-x-visible lg:pb-0">
              {parsedDoc.sections.map((sec) => (
                <button
                  key={sec.slug}
                  type="button"
                  onClick={() => handleJumpToSection(sec.slug)}
                  className={`shrink-0 border px-2 py-1 text-left font-mono text-[10px] leading-snug transition-colors lg:shrink lg:border-transparent lg:px-2 lg:py-1.5 ${
                    sec.level === 3 ? "lg:pl-4" : "font-semibold"
                  } ${tableBorderClass} ${mutedClass} hover:border-[#c89e52]/60 hover:text-current`}
                >
                  {sec.text}
                </button>
              ))}
            </div>
          </aside>

          {/* Pure React JSX Markdown Viewport */}
          <article
            ref={scrollContainerRef}
            className="scroll-contain min-w-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7"
          >
            <div className="mx-auto max-w-3xl space-y-4 text-[13px] leading-relaxed sm:text-sm">
              {parsedDoc.blocks.map((block, bIdx) => {
                if (block.type === "heading") {
                  if (block.level === 1) {
                    return (
                      <h1
                        key={bIdx}
                        data-doc-section={block.slug}
                        className={`border-b pb-2 font-mono text-lg font-bold tracking-wide sm:text-xl ${tableBorderClass} ${accentTextClass}`}
                      >
                        {renderInlineNodes(block.text, inlineCodeClass, linkClass, strongClass)}
                      </h1>
                    );
                  }
                  if (block.level === 2) {
                    return (
                      <h2
                        key={bIdx}
                        data-doc-section={block.slug}
                        className={`pt-3 font-mono text-sm font-bold uppercase tracking-wide sm:text-base ${accentTextClass}`}
                      >
                        {renderInlineNodes(block.text, inlineCodeClass, linkClass, strongClass)}
                      </h2>
                    );
                  }
                  if (block.level === 3) {
                    return (
                      <h3
                        key={bIdx}
                        data-doc-section={block.slug}
                        className={`pt-2 font-mono text-xs font-bold uppercase tracking-wide sm:text-sm ${strongClass}`}
                      >
                        {renderInlineNodes(block.text, inlineCodeClass, linkClass, strongClass)}
                      </h3>
                    );
                  }
                  return (
                    <h4 key={bIdx} data-doc-section={block.slug} className={`pt-1 text-xs font-bold ${strongClass}`}>
                      {renderInlineNodes(block.text, inlineCodeClass, linkClass, strongClass)}
                    </h4>
                  );
                }

                if (block.type === "paragraph") {
                  return (
                    <p key={bIdx} className="break-words">
                      {renderInlineNodes(block.text, inlineCodeClass, linkClass, strongClass)}
                    </p>
                  );
                }

                if (block.type === "blockquote") {
                  return (
                    <blockquote key={bIdx} className={`space-y-1 px-3.5 py-2.5 text-xs sm:text-[13px] ${quoteClass}`}>
                      {block.lines.map((line, lIdx) => (
                        <p key={lIdx}>
                          {renderInlineNodes(line, inlineCodeClass, linkClass, strongClass)}
                        </p>
                      ))}
                    </blockquote>
                  );
                }

                if (block.type === "code") {
                  return (
                    <div key={bIdx} className={`overflow-x-auto p-3 font-mono text-[11px] leading-relaxed ${codeBlockClass}`}>
                      {block.lang && (
                        <div className={`mb-1.5 text-[9px] uppercase tracking-wider ${mutedClass}`}>
                          {block.lang}
                        </div>
                      )}
                      <pre className="m-0 whitespace-pre">{block.content}</pre>
                    </div>
                  );
                }

                if (block.type === "ul") {
                  return (
                    <ul key={bIdx} className="list-disc space-y-1.5 pl-5">
                      {block.items.map((item, iIdx) => (
                        <li key={iIdx} className="break-words">
                          {renderInlineNodes(item, inlineCodeClass, linkClass, strongClass)}
                        </li>
                      ))}
                    </ul>
                  );
                }

                if (block.type === "ol") {
                  return (
                    <ol key={bIdx} className="list-decimal space-y-1.5 pl-5">
                      {block.items.map((item, iIdx) => (
                        <li key={iIdx} className="break-words">
                          {renderInlineNodes(item, inlineCodeClass, linkClass, strongClass)}
                        </li>
                      ))}
                    </ol>
                  );
                }

                if (block.type === "table") {
                  return (
                    <div key={bIdx} className={`overflow-x-auto border ${tableBorderClass}`}>
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className={`font-mono text-[10px] uppercase ${tableHeaderClass}`}>
                          <tr>
                            {block.headers.map((h, hIdx) => (
                              <th key={hIdx} className={`border-b px-3 py-2 font-bold ${tableBorderClass}`}>
                                {renderInlineNodes(h, inlineCodeClass, linkClass, strongClass)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className={`divide-y ${isDaylight ? "divide-[#d9ceb9]" : "divide-[#c8a05a]/15"}`}>
                          {block.rows.map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-[#c8a05a]/5">
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="px-3 py-2 align-top break-words">
                                  {renderInlineNodes(cell, inlineCodeClass, linkClass, strongClass)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }

                return <hr key={bIdx} className={`border-t ${tableBorderClass}`} />;
              })}
            </div>
          </article>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default ProjectDocsDrawer;
