import React from "react";
import { Activity, CheckCircle2, Copy, Download } from "lucide-react";
import type { TranslationPack } from "../../i18n/translations";

interface ArchitectureAdrTabProps {
  t: TranslationPack;
  copiedCto: boolean;
  exportedAudit: boolean;
  onCopyCtoBrief: () => void;
  onExportAuditJson: () => void;
}

const ArchitectureAdrTab: React.FC<ArchitectureAdrTabProps> = ({
  t,
  copiedCto,
  exportedAudit,
  onCopyCtoBrief,
  onExportAuditJson,
}) => {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="space-y-4 border border-white/10 bg-[#0D1117] p-5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
          <h2 className="font-mono text-xs font-bold uppercase text-amber-300">{t.adr.adr1Title}</h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onCopyCtoBrief}
              className="inline-flex items-center gap-1.5 border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] text-amber-200 hover:bg-amber-500/25"
            >
              {copiedCto ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCto ? t.adr.copiedBrief : t.adr.copyBrief}
            </button>
            <button
              type="button"
              onClick={onExportAuditJson}
              className="inline-flex items-center gap-1.5 border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1 font-mono text-[11px] text-emerald-200 hover:bg-emerald-500/25"
            >
              {exportedAudit ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
              {t.adr.exportAudit}
            </button>
          </div>
        </div>

        <div className="space-y-3 text-sm leading-relaxed text-slate-300">
          <p>
            <strong className="text-white">{t.adr.problemLabel}</strong> {t.adr.problemText}
          </p>
          <p>
            <strong className="text-white">{t.adr.solutionLabel}</strong> {t.adr.solutionText}
          </p>
          <p>
            <strong className="text-white">{t.adr.browserProofLabel}</strong> {t.adr.browserProofText}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-3 sm:grid-cols-2">
          <div className="border border-cyan-500/25 bg-[#080A0D] p-3">
            <div className="font-mono text-[11px] font-bold uppercase text-cyan-300">{t.adr.adr2Title}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{t.adr.adr2Summary}</p>
          </div>
          <div className="border border-rose-500/25 bg-[#080A0D] p-3">
            <div className="font-mono text-[11px] font-bold uppercase text-rose-300">{t.adr.adr3Title}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{t.adr.adr3Summary}</p>
          </div>
        </div>
      </div>

      <div className="border border-white/10 bg-[#0D1117] p-5 lg:col-span-5">
        <div className="mb-2 border-b border-white/10 pb-2 font-mono text-xs font-bold uppercase text-cyan-300">
          {t.adr.contractTitle}
        </div>
        <pre className="overflow-x-auto bg-[#06080B] p-3 font-mono text-[11px] leading-relaxed text-slate-200">
{`[JsonConverter(typeof(JsonStringEnumConverter<MisfirePolicy>))]
public enum MisfirePolicy { SKIP, FIRE_ONCE, CATCH_UP }

[ImmutableObject(true)]
public sealed record FencingGuardResult(
    string PartitionKey,
    bool Accepted,
    int HttpStatus,         // 409 STALE_FENCING_TOKEN
    long SubmittedToken,
    long CurrentEpoch,
    bool QuorumSatisfied);

[JsonSourceGenerationOptions(
    PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(TimerScheduleReplayResult))]
[JsonSerializable(typeof(FencingGuardResult))]
public sealed partial class ChronicleJsonContext
    : JsonSerializerContext;`}
        </pre>
        <div className="mt-3 flex flex-wrap gap-2 font-mono text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1 border border-white/10 px-2 py-1">
            <Activity className="h-3 w-3 text-emerald-400" /> {t.adr.ciBadge}
          </span>
          <a
            href="https://github.com/tvt987/chronicle-durable-engine"
            target="_blank"
            rel="noreferrer"
            className="border border-amber-400/40 bg-amber-500/10 px-2 py-1 text-amber-300 hover:bg-amber-500/20"
          >
            {t.adr.githubRepo}
          </a>
          <a
            href="https://tvt987.github.io/"
            target="_blank"
            rel="noreferrer"
            className="border border-white/15 px-2 py-1 text-slate-300 hover:text-white"
          >
            {t.adr.portfolioHub}
          </a>
        </div>
      </div>
    </div>
  );
};

export default ArchitectureAdrTab;
