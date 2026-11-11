"use client";

import * as React from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { MobileNav } from "@/components/layout/mobile-nav";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = React.useState(false);
  return (
    <div className="app-canvas flex min-h-svh w-full">
      <aside className={`motion-sidebar hidden md:sticky md:top-0 md:flex md:h-svh md:flex-shrink-0 ${collapsed ? "md:w-16" : "md:w-64"}`}>
        <Sidebar className="w-full" collapsed={collapsed} onToggle={() => setCollapsed((value) => !value)} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col pb-14 md:pb-0">
        <main className="flex-1">{children}</main>
      </div>
      <MobileNav />
    </div>
  );
}
