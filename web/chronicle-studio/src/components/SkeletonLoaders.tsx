import React from "react";

export const Stage3DSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="Loading 3D durable pipeline arena"
    className="relative flex h-[320px] w-full flex-col justify-between overflow-hidden border border-white/10 bg-[#080A0D] p-3"
  >
    <div className="flex gap-2">
      <div className="h-5 w-60 animate-pulse border border-white/10 bg-[#0D1117]" />
      <div className="h-5 w-28 animate-pulse border border-amber-500/20 bg-amber-500/5" />
    </div>
    <div className="mx-auto grid w-full max-w-2xl grid-cols-6 items-end gap-3 px-4">
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <div
          key={idx}
          className="h-24 animate-pulse border border-white/10 bg-[#0D1117]"
          style={{ animationDelay: `${idx * 90}ms` }}
        />
      ))}
    </div>
    <div className="grid grid-cols-6 gap-1">
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <div key={idx} className="h-5 animate-pulse border border-white/10 bg-[#0D1117]" />
      ))}
    </div>
  </div>
);

export const TabPanelSkeleton: React.FC<{ label?: string }> = ({ label = "HYDRATING MODULE..." }) => (
  <div
    role="status"
    aria-label={label}
    className="space-y-4 border border-white/10 bg-[#0D1117] p-5"
  >
    <div className="flex items-center justify-between border-b border-white/10 pb-3">
      <div className="h-4 w-72 animate-pulse bg-white/10" />
      <span className="font-mono text-[10px] tracking-widest text-amber-300/80">{label}</span>
    </div>
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="h-56 animate-pulse border border-white/5 bg-[#080A0D] lg:col-span-5" />
      <div className="h-56 animate-pulse border border-white/5 bg-[#080A0D] lg:col-span-7" />
    </div>
  </div>
);
