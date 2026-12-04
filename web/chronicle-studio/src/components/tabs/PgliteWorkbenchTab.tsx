import React from "react";
import { Play } from "lucide-react";
import { PRESET_QUERIES, type SqlQueryOutput } from "../../engines/pgliteEngine";
import type { Lang, TranslationPack } from "../../i18n/translations";

interface PgliteWorkbenchTabProps {
  t: TranslationPack;
  lang: Lang;
  pgMode: "BOOTING" | "PGLITE_WASM_POSTGRES_17" | "FALLBACK_MEMORY";
  sqlText: string;
  setSqlText: (sql: string) => void;
  sqlOutput: SqlQueryOutput | null;
  onExecuteSql: (queryOverride?: string) => void;
}

const PgliteWorkbenchTab: React.FC<PgliteWorkbenchTabProps> = ({
  t,
  lang,
  pgMode,
  sqlText,
  setSqlText,
  sqlOutput,
  onExecuteSql,
}) => {
  return (
    <div className="space-y-4">
      <div className="border border-white/10 bg-[#0D1117] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-300">
              {t.pglite.heading}
            </h2>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400">{t.pglite.subtitle}</p>
          </div>
          <span className="border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] text-emerald-300">
            {t.pglite.modePrefix}: {pgMode}
          </span>
        </div>

        <div className="mb-3 flex flex-wrap gap-1.5">
          {PRESET_QUERIES.map((pq) => (
            <button
              key={pq.id}
              type="button"
              onClick={() => onExecuteSql(pq.sql)}
              className="border border-white/15 bg-[#080A0D] px-2.5 py-1 font-mono text-[11px] text-slate-300 transition hover:border-amber-400/60 hover:text-amber-300"
            >
              {lang === "VI" ? pq.labelVi : pq.label}
            </button>
          ))}
        </div>

        <textarea
          value={sqlText}
          onChange={(e) => setSqlText(e.target.value)}
          rows={6}
          spellCheck={false}
          className="w-full border border-white/15 bg-[#06080B] p-3 font-mono text-xs text-emerald-200 focus:border-amber-400 focus:outline-none"
        />

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[11px] text-slate-400">
            {t.pglite.tablesLabel}: <code className="text-slate-200">ledger_accounts</code>,{" "}
            <code className="text-slate-200">workflow_events</code>,{" "}
            <code className="text-slate-200">outbox_messages</code>,{" "}
            <code className="text-slate-200">durable_timers</code>,{" "}
            <code className="text-slate-200">fencing_audit_log</code>
          </span>
          <button
            type="button"
            onClick={() => onExecuteSql()}
            className="inline-flex items-center gap-1.5 border border-amber-400/60 bg-amber-500/20 px-4 py-1.5 font-mono text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
          >
            <Play className="h-3.5 w-3.5" /> {t.pglite.btnExecute}
          </button>
        </div>
      </div>

      {sqlOutput && (
        <div className="border border-white/10 bg-[#0D1117] p-4">
          <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-slate-400">
            <span>
              {t.pglite.resultSetPrefix}: <strong className="text-white">{sqlOutput.rowCount}</strong>{" "}
              {t.pglite.rowsLabel} · <strong className="text-emerald-300">{sqlOutput.elapsedMs} ms</strong> (
              {sqlOutput.engineMode})
            </span>
          </div>
          {sqlOutput.error ? (
            <div className="border border-rose-500/40 bg-rose-500/10 p-3 font-mono text-xs text-rose-300">
              {t.pglite.sqlErrorPrefix}: {sqlOutput.error}
            </div>
          ) : (
            <div className="max-h-[340px] overflow-auto">
              <table className="w-full border-collapse text-left font-mono text-[11px]">
                <thead className="sticky top-0 bg-[#11161F] text-[10px] uppercase text-slate-400">
                  <tr>
                    {sqlOutput.columns.map((col) => (
                      <th key={col} className="border-b border-white/10 px-2.5 py-1.5">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {sqlOutput.rows.map((r, idx) => (
                    <tr key={idx} className="hover:bg-white/[0.02]">
                      {sqlOutput.columns.map((col) => (
                        <td key={col} className="whitespace-pre-wrap px-2.5 py-1.5 text-slate-200">
                          {typeof r[col] === "object" && r[col] !== null
                            ? JSON.stringify(r[col])
                            : String(r[col] ?? "NULL")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PgliteWorkbenchTab;
