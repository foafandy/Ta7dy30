"use client";

import { useState } from "react";

export function BeforeAfter({
  before,
  after,
  beforeLabel,
  afterLabel,
}: {
  before: string;
  after: string;
  beforeLabel: string;
  afterLabel: string;
}) {
  const [value, setValue] = useState(50);
  return (
    <div className="space-y-2">
      <div className="relative aspect-[4/5] w-full overflow-hidden rounded-2xl border border-line bg-black/40">
        <img src={after} alt={afterLabel} className="absolute inset-0 h-full w-full object-cover" />
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ width: `${value}%` }}
        >
          <img
            src={before}
            alt={beforeLabel}
            className="h-full w-full object-cover"
            style={{ width: `${100 / Math.max(value, 1) * 100}%`, maxWidth: "none" }}
          />
        </div>
        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-mint/90 shadow-[0_0_12px_rgba(15,124,75,0.35)]"
          style={{ left: `${value}%` }}
        />
        <span className="absolute bottom-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
          {beforeLabel}
        </span>
        <span className="absolute bottom-2 right-2 rounded-full bg-mint px-2 py-0.5 text-[10px] font-bold text-white">
          {afterLabel}
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(event) => setValue(Number(event.target.value))}
        className="w-full accent-[#0f7c4b]"
        aria-label={`${beforeLabel} / ${afterLabel}`}
      />
    </div>
  );
}
