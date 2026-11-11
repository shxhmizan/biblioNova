"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FilePlus2, History, Info, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const NAV_ITEMS = [
  { href: "/analyze", label: "New Analysis", icon: FilePlus2 },
  { href: "/sessions", label: "Sessions", icon: History },
  { href: "/about", label: "About", icon: Info },
];

export function Sidebar({ className, collapsed = false, onToggle }: { className?: string; collapsed?: boolean; onToggle?: () => void }) {
  const pathname = usePathname();

  return (
    <div
      className={cn(
        "flex h-full flex-col border-r border-sidebar-border bg-sidebar/95 text-sidebar-foreground shadow-[inset_-1px_0_0_var(--surface-highlight),10px_0_30px_-24px_var(--surface-deep)] backdrop-blur-xl",
        className
      )}
    >
      <div className={cn("flex gap-2 py-5", collapsed ? "flex-col items-center px-2" : "items-center justify-between px-3")}>
      <Link
        href="/"
        aria-label="BiblioNova home"
        title={collapsed ? "BiblioNova home" : undefined}
        className="flex min-w-0 items-center gap-2 text-sidebar-foreground"
      >
        <BrandLogo compact className="[&>svg]:h-6 [&>svg]:w-7" />
      </Link>
      <Button variant="ghost" size="icon" className="size-8 shrink-0" onClick={onToggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} aria-controls="desktop-sidebar-navigation">
        {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
      </Button>
      </div>

      <div className="mx-5 metal-rule" />
      <nav id="desktop-sidebar-navigation" aria-label="Main navigation" className={cn("flex flex-1 flex-col gap-1.5 pt-5", collapsed ? "px-2" : "px-3")}>
        {NAV_ITEMS.map((item) => {
          const active =
            item.href === "/analyze"
              ? pathname === "/analyze"
              : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              title={collapsed ? item.label : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-xl border border-transparent px-3 py-2.5 text-sm transition-all",
                collapsed && "justify-center gap-0 px-0",
                active
                  ? "border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground font-medium shadow-[inset_0_1px_0_var(--surface-highlight),0_7px_14px_-12px_var(--surface-deep)]"
                  : "text-sidebar-foreground/70 hover:border-sidebar-border/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
              )}
            >
              <Icon className="size-4 shrink-0" strokeWidth={2} />
              <span aria-hidden={collapsed} className={cn("motion-sidebar-label", collapsed ? "max-w-0 opacity-0" : "max-w-40 opacity-100")}>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className={cn("flex items-center justify-between border-t border-sidebar-border py-4 shadow-[inset_0_1px_0_var(--surface-highlight)]", collapsed ? "flex-col gap-3 px-2" : "px-4")}>
        <div className="flex items-center gap-2">
          <div title="Researcher" aria-label="Researcher" className="flex size-8 items-center justify-center rounded-full border border-sidebar-border bg-sidebar-accent text-xs font-medium text-sidebar-accent-foreground shadow-[inset_0_1px_0_var(--surface-highlight)]">
            R
          </div>
          {!collapsed && <span className="text-xs text-sidebar-foreground/60">Researcher</span>}
        </div>
        <ThemeToggle />
      </div>
    </div>
  );
}
