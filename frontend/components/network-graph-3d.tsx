"use client";

import * as React from "react";
import ForceGraph3D, { type ForceGraphMethods } from "react-force-graph-3d";
import { categoricalColor } from "@/lib/chart-colors";
import { nodeRadius, type NetworkNode, type NetworkLink } from "@/components/network-graph";

export default function NetworkGraph3D({ nodes, links, mode, width, height }: {
  nodes: NetworkNode[];
  links: NetworkLink[];
  mode: "light" | "dark";
  width: number;
  height: number;
}) {
  const ref = React.useRef<ForceGraphMethods>(undefined);
  const configured = React.useRef(false);
  const settled = React.useRef(false);
  const [hovered, setHovered] = React.useState<NetworkNode | null>(null);
  const signature = JSON.stringify([nodes, links]);
  const data = React.useMemo(() => ({
    nodes: nodes.map(n => ({ ...n })), links: links.map(l => ({ ...l })),
    // Each renderer mutates its private layout copy, never the saved network.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [signature]);
  const max = Math.max(1, ...nodes.map(n => n.value));
  React.useEffect(() => {
    if (settled.current) ref.current?.zoomToFit(400, 35);
  }, [width, height]);

  return <div className="relative" role="group" aria-label="3D network visualization">
    <ForceGraph3D
      ref={ref}
      graphData={data}
      width={width} height={height}
      numDimensions={3}
      backgroundColor={mode === "dark" ? "#101827" : "#ffffff"}
      nodeRelSize={4}
      nodeVal={n => (nodeRadius(Number(n.value ?? 0), max) / 4) ** 3}
      nodeColor={n => categoricalColor(Number(n.cluster ?? 0), mode)}
      nodeOpacity={0.95}
      nodeLabel={() => ""}
      onNodeHover={n => setHovered(n ? { id: String(n.id), label: String(n.label), value: Number(n.value), cluster: Number(n.cluster) } : null)}
      linkWidth={l => Math.min(2.5, Math.max(0.3, Math.sqrt(Number(l.weight ?? 1)) * 0.3))}
      linkColor={() => mode === "dark" ? "#a2b0c8" : "#7a879c"}
      linkOpacity={0.3}
      showNavInfo={false}
      d3AlphaDecay={0.025}
      d3VelocityDecay={0.35}
      cooldownTicks={200}
      onEngineTick={() => {
        if (!ref.current || configured.current) return;
        configured.current = true;
        ref.current.d3Force("charge")?.strength(-160);
        ref.current.d3Force("link")?.distance(90).strength(0.15);
      }}
      onEngineStop={() => { settled.current = true; ref.current?.zoomToFit(500, 35); }}
    />
    <div className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] rounded-lg border border-border bg-card/90 px-3 py-2 text-sm text-muted-foreground backdrop-blur" aria-live="polite">
      {hovered ? <><span className="font-medium text-foreground">{hovered.label}</span><span className="ml-2">Weight: {hovered.value}</span></> : "Drag to rotate · Scroll to zoom · Hover for details"}
    </div>
  </div>;
}
