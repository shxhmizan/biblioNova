"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, Menu } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { AccountButton } from "@/components/auth/guest-banner";
import styles from "@/app/landing.module.css";

export function LandingHeader() {
  const headerRef = useRef<HTMLElement>(null);
  function closeMenus() { headerRef.current?.querySelectorAll("details[open]").forEach(menu => menu.removeAttribute("open")); }
  useEffect(() => {
    const header = headerRef.current;
    const root = header?.closest("[data-landing]");
    if (!header || !root) return;
    const sections = root.querySelectorAll<HTMLElement>("[data-nav-tone]");
    let frame: number | null = null;
    function updateTone() {
      frame = null;
      const top = header!.getBoundingClientRect().bottom;
      let visibleArea = 0;
      let tone = "dark";
      let overHero = false;
      for (const section of sections) {
        const bounds = section.getBoundingClientRect();
        const visible = Math.max(0, Math.min(bounds.bottom, window.innerHeight) - Math.max(bounds.top, top));
        if (visible > visibleArea) { visibleArea = visible; tone = section.dataset.navTone || "dark"; overHero = section.dataset.hero !== undefined; }
      }
      header!.dataset.tone = tone;
      header!.dataset.overHero = String(overHero);
    }
    function schedule() { if (frame === null) frame = requestAnimationFrame(updateTone); }
    function outside(event: PointerEvent) { if (event.target instanceof Node && !headerRef.current?.contains(event.target)) closeMenus(); }
    const observer = new ResizeObserver(schedule);
    sections.forEach(section => observer.observe(section));
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("hashchange", schedule);
    window.addEventListener("pageshow", schedule);
    document.addEventListener("pointerdown", outside);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("hashchange", schedule);
      window.removeEventListener("pageshow", schedule);
      document.removeEventListener("pointerdown", outside);
    };
  }, []);

  return <header ref={headerRef} className={styles.header} data-landing-header data-tone="dark" data-over-hero="true" onKeyDown={event => { if (event.key === "Escape") { const openMenu = headerRef.current?.querySelector("details[open]"); closeMenus(); openMenu?.querySelector("summary")?.focus(); } }}>
    <Link href="/" aria-label="BiblioNova home" className={styles.brand} onClick={closeMenus}><BrandLogo compact /><span>BiblioNova</span></Link>
    <nav className={styles.desktopNav} aria-label="Main navigation">
      <details className={styles.navMenu}>
        <summary>Workspace <ChevronDown size={12} aria-hidden="true" /></summary>
        <div className={styles.navDropdown} onClick={event => { if (event.target instanceof Element && event.target.closest("a")) closeMenus(); }}>
          <Link href="/analyze">Start research <ArrowUpRight size={14} /></Link><Link href="/sessions">Saved sessions</Link><Link href="/reports">Research reports</Link>
        </div>
      </details>
      <Link href="/discover" onClick={closeMenus}>Discover</Link>
      <a href="#workflow" onClick={closeMenus}>Workflow</a>
      <a href="#plans" onClick={closeMenus}>Plans</a>
      <Link href="/about" onClick={closeMenus}>About</Link>
    </nav>
    <div className={styles.headerActions}><div className={styles.account}><AccountButton showSignOut={false} /></div><Link href="/analyze" className={styles.navCta}>try BiblioNova</Link>
      <details className={styles.mobileNav}>
        <summary aria-label="Open navigation menu"><Menu size={20} aria-hidden="true" /></summary>
        <nav aria-label="Mobile navigation" className={styles.mobileNavPanel} onClick={event => { if (event.target instanceof Element && event.target.closest("a")) closeMenus(); }}>
          <Link href="/analyze">try BiblioNova</Link><Link href="/discover">Discover literature</Link><Link href="/sessions">Saved sessions</Link><Link href="/reports">Research reports</Link><a href="#workflow">Workflow</a><a href="#plans">Subscription plans</a><Link href="/about">About BiblioNova</Link>
        </nav>
      </details>
    </div>
  </header>;
}
