import { Lightbulb } from "lucide-react";
import type { Recommendation } from "@/lib/types";

export function RecommendationCard({
  recommendation,
  embedded = false,
}: {
  recommendation: Recommendation;
  embedded?: boolean;
}) {
  return (
    <div className={embedded ? "space-y-3" : "surface-raised rounded-xl p-4"}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">Recommended future research</p>
      <div className="flex items-start gap-2.5">
        <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={2} />
        <h3 className="font-medium text-foreground">{recommendation.topic}</h3>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{recommendation.rationale}</p>
      {recommendation.necessity_points?.length === 3 ? <div>
        <h4 className="text-sm font-medium">Why this research matters</h4>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          {recommendation.necessity_points.map((point, index) => <li key={index}>{point}</li>)}
        </ul>
      </div> : <p className="text-xs text-muted-foreground">This saved analysis predates the three-point explanation. Run a new analysis to generate it.</p>}
      <div className="mt-3 rounded-md bg-muted/60 px-3 py-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Suggested methodology
        </span>
        <p className="mt-0.5 text-sm text-foreground">{recommendation.suggested_methodology}</p>
      </div>
    </div>
  );
}
