"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Users, TrendingUp, FilePlus2, FileText, History, CreditCard, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { AccountButton } from "@/components/auth/guest-banner";

const NAV_ITEMS = [
  { href: "/trending", label: "Trending", icon: TrendingUp },
  { href: "/bibliohub", label: "BiblioHub", icon: Users },
  { href: "/analyze", label: "Analyze", icon: FilePlus2 },
  { href: "/sessions", label: "Sessions", icon: History },
  { href: "/reports", label: "Report Generation", icon: FileText },
  { href: "/settings", label: "Plan & settings", icon: CreditCard },
  { href: "/about", label: "About", icon: Info },
];

export function MobileNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Main navigation" className="fixed inset-x-0 bottom-0 z-40 flex overflow-x-auto border-t border-sidebar-border bg-sidebar/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-18px_var(--surface-deep)] backdrop-blur-xl md:hidden">
      {NAV_ITEMS.map((item) => {
        const active =
          item.href === "/analyze" ? pathname === "/analyze" : pathname.startsWith(item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-w-20 flex-1 flex-col items-center gap-1 px-2 py-2.5 text-center text-sm leading-tight",
              active ? "text-primary" : "text-sidebar-foreground/60"
            )}
          >
            <Icon className="size-5" strokeWidth={2} />
            {item.label}
          </Link>
        );
      })}
      <div className="flex min-w-16 flex-1 items-center justify-center py-2"><AccountButton collapsed /></div>
    </nav>
  );
}
