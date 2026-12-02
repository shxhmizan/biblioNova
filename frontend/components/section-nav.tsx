"use client";

export interface SectionNavItem {
  id: string;
  label: string;
  disabled?: boolean;
}

export function SectionNav({ items, activeId, onSelect }: { items: SectionNavItem[]; activeId?: string; onSelect?: (id: string) => void }) {
  return (
    <div className="sticky top-0 z-10 w-full min-w-0 overflow-x-auto border-b border-border bg-card/80 px-4 shadow-[inset_0_-1px_0_var(--surface-highlight)] backdrop-blur-xl md:px-6">
      <nav aria-label="Analysis sections" className="mx-auto flex w-max min-w-full justify-center gap-1 rounded-full py-3">
        {items.map((item) =>
          item.disabled ? (
            <span
              key={item.id}
              className="shrink-0 rounded-lg border border-transparent px-3 py-1.5 text-sm text-muted-foreground/40"
            >
              {item.label}
            </span>
          ) : (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={activeId === item.id ? "location" : undefined}
              onClick={onSelect ? (event) => { event.preventDefault(); onSelect(item.id); } : undefined}
              className={`shrink-0 rounded-full border px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring ${activeId === item.id ? "border-primary/20 bg-primary/10 font-medium text-primary" : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"}`}
            >
              {item.label}
            </a>
          )
        )}
      </nav>
    </div>
  );
}
