interface ViralityBadgeProps {
  score: number;
}

export function ViralityBadge({ score }: ViralityBadgeProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const isHigh = clamped >= 80;
  const isMedium = clamped >= 60 && clamped < 80;

  const toneClass = isHigh
    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
    : isMedium
      ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
      : "border-zinc-700 bg-zinc-800/70 text-zinc-300";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${toneClass}`}
      aria-label={`Virality score ${clamped} out of 100`}
    >
      <span>Score</span>
      <span>{clamped}/100</span>
    </span>
  );
}
