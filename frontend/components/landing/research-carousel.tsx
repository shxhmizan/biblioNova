"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { ResearchArtwork } from "./research-artwork";
import styles from "@/app/landing.module.css";

const FEATURES = [
  { title: "Literature discovery", tag: "BUILD YOUR CORPUS", description: "Search OpenAlex and arXiv, or bring your own BibTeX collection. Start with the literature that matters.", variant: "discovery" },
  { title: "Citation intelligence", tag: "FOLLOW THE EVIDENCE", description: "Explore publication patterns and citation signals to understand the shape of your selected literature.", variant: "citations" },
  { title: "Connected themes", tag: "SEE THE BIGGER PICTURE", description: "Reveal thematic clusters and discover the connections that bring your research landscape into focus.", variant: "themes" },
  { title: "Emerging directions", tag: "ASK WHAT COMES NEXT", description: "Explore candidate gaps grounded in your corpus. Turn promising connections into questions worth asking.", variant: "gaps" },
  { title: "Report generation", tag: "SHAPE YOUR NARRATIVE", description: "Bring the findings together in an editable report. Review, refine, save, and export your PDF.", variant: "report" },
] as const;

export function ResearchCarousel() {
  const [active, setActive] = useState(2);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const touchStart = useRef<number | null>(null);
  useEffect(() => {
    if (hovered || focused) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timer = window.setInterval(() => {
      if (!reducedMotion.matches && !document.hidden) setActive(current => (current + 1) % FEATURES.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [hovered, focused]);
  function move(direction: number) { setActive(current => (current + direction + FEATURES.length) % FEATURES.length); }
  return <div className={styles.carousel} role="region" aria-roledescription="carousel" aria-label="Explore the research workflow" tabIndex={0}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    onKeyDown={event => { if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); move(event.key === "ArrowRight" ? 1 : -1); } }}
    onTouchStart={event => { touchStart.current = event.changedTouches[0].clientX; }}
    onTouchEnd={event => { if (touchStart.current !== null) { const delta = touchStart.current - event.changedTouches[0].clientX; if (Math.abs(delta) > 40) move(delta > 0 ? 1 : -1); } touchStart.current = null; }}>
    <div className={styles.carouselStage}>{FEATURES.map((feature, i) => {
      const offset = ((i - active + FEATURES.length + 2) % FEATURES.length) - 2;
      return <button type="button" key={feature.title} className={styles.featureCard} data-offset={offset} data-variant={feature.variant} aria-label={`${feature.title}${i === active ? ", selected" : ", select slide"}`} aria-pressed={i === active} tabIndex={i === active ? 0 : -1} onClick={() => setActive(i)} style={{ zIndex: 5 - Math.abs(offset) }}>
        <span className={styles.cardTop}><span>0{i + 1} / EXPLORE</span><ArrowUpRight size={18} /></span>
        <div className={styles.cardArtwork}><ResearchArtwork variant={feature.variant} /></div>
        <div className={styles.cardCopy}><span>{feature.tag}</span><h3>{feature.title}</h3><p>{feature.description}</p><span className={styles.cardFoot}>{i === active ? "IN FOCUS" : "EXPLORE THIS STAGE"}<ArrowUpRight size={15} /></span></div>
      </button>;
    })}</div>
    <div className={styles.carouselControls}><button type="button" aria-label="Previous research stage" onClick={() => move(-1)}><ArrowLeft size={18} /></button><span aria-live={hovered || focused ? "polite" : "off"} aria-atomic="true">0{active + 1}<span> / 05 — {FEATURES[active].title}</span></span><button type="button" aria-label="Next research stage" onClick={() => move(1)}><ArrowRight size={18} /></button></div>
  </div>;
}
