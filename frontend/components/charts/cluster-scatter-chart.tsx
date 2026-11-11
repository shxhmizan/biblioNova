"use client";

import { ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { categoricalColor } from "@/lib/chart-colors";
import type { EmbeddingPoint, SemanticCluster } from "@/lib/types";

export function ClusterScatterChart({
  points,
  clusters,
  mode,
}: {
  points: EmbeddingPoint[];
  clusters: SemanticCluster[];
  mode: "light" | "dark";
}) {
  const byCluster = clusters.map((cluster) => ({
    id: cluster.cluster_id,
    label: cluster.label,
    color: categoricalColor(cluster.cluster_id, mode),
    data: points.filter((p) => p.cluster_id === cluster.cluster_id),
  }));

  return (
    <ResponsiveContainer width="100%" height={320}>
      <ScatterChart margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <XAxis type="number" dataKey="x" name="Principal component 1" tick={{ fontSize: 10 }} label={{ value: "PC1", position: "insideBottomRight", offset: -4 }} domain={["dataMin - 0.05", "dataMax + 0.05"]} />
        <YAxis type="number" dataKey="y" name="Principal component 2" tick={{ fontSize: 10 }} label={{ value: "PC2", angle: -90, position: "insideLeft" }} domain={["dataMin - 0.05", "dataMax + 0.05"]} />
        <ZAxis range={[24, 24]} />
        <Tooltip
          cursor={{ strokeDasharray: "3 3" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const point = payload[0].payload as EmbeddingPoint;
            return (
              <div className="max-w-xs space-y-1 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md">
                <p className="font-medium">{point.title || point.record_id}</p>
                <p className="break-all text-muted-foreground">{point.record_id}</p>
                <p>{clusters.find((cluster) => cluster.cluster_id === point.cluster_id)?.label}</p>
              </div>
            );
          }}
        />
        {byCluster.map((c) => (
          <Scatter key={c.id} name={c.label} data={c.data} fill={c.color} fillOpacity={0.75} isAnimationActive={false} />
        ))}
      </ScatterChart>
    </ResponsiveContainer>
  );
}
