import { cn } from "@/lib/utils";

/** Uses the supplied artwork with SVG viewports to omit transparent margins. */
export function BrandLogo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <span role="img" aria-label="BiblioNova" className={cn("inline-flex shrink-0 items-center gap-2", className)}>
      <svg aria-hidden="true" viewBox="150 172 438 382" className="h-8 w-[38px] shrink-0 overflow-hidden">
        <image href="/brand/biblionova-logo.png" width="2172" height="724" />
      </svg>
      {!compact && <svg aria-hidden="true" viewBox="650 172 1425 382" className="h-8 w-[123px] overflow-hidden dark:brightness-0 dark:invert">
        <image href="/brand/biblionova-logo.png" width="2172" height="724" />
      </svg>}
    </span>
  );
}
