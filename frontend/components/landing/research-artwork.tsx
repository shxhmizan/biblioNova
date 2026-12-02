// Deterministic artwork keeps decorative previews identical during hydration.
const POINTS = Array.from({ length: 76 }, (_, i) => {
  const angle = i * 2.39996;
  const radius = Math.sqrt((i + 0.5) / 76);
  return { x: 500 + Math.cos(angle) * radius * 410, y: 240 + Math.sin(angle) * radius * 198, r: i % 11 === 0 ? 8 : i % 5 === 0 ? 4 : 2 };
});

export function ResearchArtwork({ variant }: { variant: "hero" | "discovery" | "citations" | "themes" | "gaps" | "report" }) {
  return <svg viewBox="0 0 1000 480" fill="none" aria-hidden="true" focusable="false">
    {variant === "report" ? <g stroke="currentColor"><rect x="285" y="65" width="430" height="370" rx="10" strokeOpacity=".4" /><path d="M335 125H590M335 150H525M335 195H660M335 215H660M335 235H590M335 365H660M335 385H610" strokeWidth="5" strokeOpacity=".35" /><path d="m345 325 65-35 65 15 65-65 65 30 45-50" strokeWidth="5" /><path d="M335 340H665" strokeOpacity=".3" /></g> : variant === "citations" ? <g>{Array.from({ length: 12 }, (_, i) => <rect key={i} x={120 + i * 65} y={375 - (45 + ((i * 37 + 25) % 225))} width="36" height={45 + ((i * 37 + 25) % 225)} rx="5" fill="currentColor" opacity={0.2 + i * .055} />)}<path d="M100 390H910" stroke="currentColor" strokeOpacity=".3" /></g> : <>
      <g stroke="currentColor">{POINTS.map((p, i) => <g key={i}>{[7, 19].map(offset => { const q = POINTS[(i + offset) % POINTS.length]; return <path key={offset} d={`M${p.x} ${p.y} Q500 ${180 + i % 180} ${q.x} ${q.y}`} opacity={i % 5 === 0 ? .25 : .09} strokeWidth={i % 7 === 0 ? 1.5 : .7} />; })}</g>)}</g>
      {POINTS.map((p, i) => <g key={i}>{p.r === 8 && <circle cx={p.x} cy={p.y} r="19" fill="currentColor" opacity=".065" />}<circle cx={p.x} cy={p.y} r={p.r} fill={i % 3 === 0 ? "#e5fff5" : "currentColor"} opacity={.4 + (i % 6) * .1} /></g>)}
      <ellipse cx="500" cy="240" rx="448" ry="211" stroke="currentColor" strokeOpacity=".12" strokeDasharray="2 10" />
      {variant === "gaps" && <circle cx="500" cy="240" r="72" stroke="#e5fff5" strokeWidth="2" strokeDasharray="5 9" />}
    </>}
  </svg>;
}
