import React from "react";
import { Cpu, Zap } from "lucide-react";
import type { StampedeMetrics } from "../../engines/chronicleEngine";
import type { TranslationPack } from "../../i18n/translations";

interface HybridCacheLabTabProps {
  t: TranslationPack;
  concurrentReqs: number;
  setConcurrentReqs: (v: number) => void;
  originDbMs: number;
  setOriginDbMs: (v: number) => void;
  stampede: StampedeMetrics;
}

const HybridCacheLabTab: React.FC<HybridCacheLabTabProps> = ({
  t,
  concurrentReqs,
  setConcurrentReqs,
  originDbMs,
  setOriginDbMs,
  stampede,
}) => {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <div className="space-y-4 border border-white/10 bg-[#0D1117] p-5 lg:col-span-5">
        <div className="border-b border-white/10 pb-2 font-mono text-xs font-bold uppercase text-amber-300">
          {t.hybrid.controlsTitle}
        </div>

        <label className="block space-y-1.5 font-mono text-xs">
          <div className="flex justify-between text-slate-300">
            <span>{t.hybrid.concurrentMissesLabel}</span>
            <span className="font-bold text-amber-300">
              {concurrentReqs} {t.hybrid.reqsUnit}
            </span>
          </div>
          <input
            type="range"
            min={32}
            max={2000}
            step={32}
            value={concurrentReqs}
            onChange={(e) => setConcurrentReqs(Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </label>

        <label className="block space-y-1.5 font-mono text-xs">
          <div className="flex justify-between text-slate-300">
            <span>{t.hybrid.originLatencyLabel}</span>
            <span className="font-bold text-cyan-300">{originDbMs} ms</span>
          </div>
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            value={originDbMs}
            onChange={(e) => setOriginDbMs(Number(e.target.value))}
            className="w-full accent-cyan-400"
          />
        </label>

        <div className="space-y-2 border-t border-white/10 pt-3 font-mono text-[11px] text-slate-300">
          <div className="flex items-center gap-2 text-emerald-300">
            <Zap className="h-3.5 w-3.5 shrink-0" />
            <span>
              {t.hybrid.singleFlightPrefix} <strong>{stampede.coalescedRequests}</strong> {t.hybrid.dbCallsEliminated}
            </span>
          </div>
          <div className="flex items-center gap-2 text-cyan-300">
            <Cpu className="h-3.5 w-3.5 shrink-0" />
            <span>
              {t.hybrid.bufferPressurePrefix}{" "}
              <strong>-{Math.round((1 - stampede.hybridAllocKb / stampede.naiveAllocKb) * 100)}%</strong>{" "}
              {t.hybrid.gcPressureSuffix}
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-4 border border-white/10 bg-[#0D1117] p-5 lg:col-span-7">
        <div className="border-b border-white/10 pb-2 font-mono text-xs font-bold uppercase text-slate-200">
          {t.hybrid.benchmarkTitle}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="border border-rose-500/35 bg-rose-500/5 p-3.5 font-mono">
            <div className="text-[10px] uppercase text-rose-300">{t.hybrid.naiveTitle}</div>
            <div className="mt-2 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">{t.hybrid.originDbHits}</span>
                <span className="font-bold text-rose-300">{stampede.naiveDbHits}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{t.hybrid.stampedeP99}</span>
                <span className="font-bold text-rose-300">{stampede.naiveP99Ms} ms</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{t.hybrid.serializerAlloc}</span>
                <span className="font-bold text-rose-300">{stampede.naiveAllocKb} KB</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{t.hybrid.coldStartImage}</span>
                <span className="text-slate-300">
                  {stampede.jitColdStartMs} ms / {stampede.jitImageMb} MB
                </span>
              </div>
            </div>
          </div>

          <div className="border border-emerald-500/45 bg-emerald-500/10 p-3.5 font-mono">
            <div className="text-[10px] uppercase text-emerald-300">{t.hybrid.hybridTitle}</div>
            <div className="mt-2 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">{t.hybrid.originDbHits}</span>
                <span className="font-bold text-emerald-300">
                  {stampede.hybridDbHits} {t.hybrid.singleFlightTag}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{t.hybrid.stampedeP99}</span>
                <span className="font-bold text-emerald-300">{stampede.hybridP99Ms} ms</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{t.hybrid.pooledBufferAlloc}</span>
                <span className="font-bold text-emerald-300">{stampede.hybridAllocKb} KB</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">{t.hybrid.coldStartImage}</span>
                <span className="font-bold text-emerald-300">
                  {stampede.aotColdStartMs} ms / {stampede.aotImageMb} MB
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-1 font-mono text-[11px]">
          <div>
            <div className="mb-1 flex justify-between text-slate-400">
              <span>
                {t.hybrid.barTitlePrefix} {stampede.concurrentRequests}
                {t.hybrid.barTitleSuffix}
              </span>
              <span className="text-emerald-300">
                {(stampede.naiveP99Ms / Math.max(1, stampede.hybridP99Ms)).toFixed(1)}
                {t.hybrid.fasterSuffix}
              </span>
            </div>
            <div className="space-y-1">
              <div className="h-3 w-full bg-white/5">
                <div className="h-full bg-rose-500/75" style={{ width: "100%" }} />
              </div>
              <div className="h-3 w-full bg-white/5">
                <div
                  className="h-full bg-emerald-400"
                  style={{
                    width: `${Math.max(
                      4,
                      Math.min(100, (stampede.hybridP99Ms / Math.max(1, stampede.naiveP99Ms)) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default HybridCacheLabTab;
