"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowUpRight, Check, Plus } from "lucide-react";
import styles from "@/app/landing.module.css";

const SHAPES = [
  "M50 8 C73 8 92 27 92 50 C92 73 73 92 50 92 C27 92 8 73 8 50 C8 27 27 8 50 8 Z",
  "M50 6 C58 6 94 42 94 50 C94 58 58 94 50 94 C42 94 6 58 6 50 C6 42 42 6 50 6 Z",
  "M50 8 C88 8 92 12 92 50 C92 88 88 92 50 92 C12 92 8 88 8 50 C8 12 12 8 50 8 Z",
];
const CORNERS = ["26px 52px 26px 26px", "40px 24px 40px 24px", "24px 24px 52px 24px"];
const PLANS = [
  { name: "Explorer", label: "FOR THE CURIOUS", description: "A starting point for your next research question.", focus: ["Finding relevant literature", "Building a considered corpus", "Exploring a research workspace"], detail: "A proposed plan for independent exploration, from discovering papers to shaping an initial research direction." },
  { name: "Researcher", label: "FOR DEEPER THINKING", description: "A clearer path from literature to your own perspective.", focus: ["Understanding connected themes", "Investigating candidate gaps", "Shaping a research narrative"], detail: "A proposed plan for sustained research, with a focus on understanding the landscape and developing an evidence-led narrative." },
  { name: "Lab", label: "FOR BIGGER AMBITIONS", description: "A future direction for labs and research groups.", focus: ["Research group requirements", "Institutional adoption needs", "Longer-term research programmes"], detail: "A proposed plan for research groups and institutional needs. Group features and final inclusions are still being defined." },
];

export function SubscriptionPlans() {
  const [selected, setSelected] = useState(1);
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const positioned = useRef(false);
  const highlighted = focused ?? hovered ?? selected;

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    gsap.registerPlugin(ScrollTrigger);
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(grid, { y: 40, opacity: .4 }, { y: 0, opacity: 1, duration: 1.1, ease: "power3.out", clearProps: "transform,opacity", scrollTrigger: { trigger: grid, start: "top 90%", once: true } });
      gsap.fromTo(grid.querySelectorAll("svg[data-plan-symbol]"), { rotation: -35, scale: .65 }, { rotation: 0, scale: 1, duration: 1.3, stagger: .12, ease: "power3.out", clearProps: "transform", scrollTrigger: { trigger: grid, start: "top 90%", once: true } });
    }, grid);
    return () => media.revert();
  }, []);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const glow = grid.querySelector<HTMLElement>("[data-plan-glow]");
    const cards = grid.querySelectorAll<HTMLElement>("[data-plan-card]");
    const icons = grid.querySelectorAll<SVGPathElement>("[data-plan-morph]");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    function update() {
      const card = cards[highlighted];
      if (!card || !glow) return;
      const duration = motion.matches || !positioned.current ? 0 : .65;
      gsap.to(glow, { x: card.offsetLeft, y: card.offsetTop - (motion.matches ? 0 : 6), width: card.offsetWidth, height: card.offsetHeight, borderRadius: CORNERS[highlighted], opacity: 1, duration, ease: "power3.out", overwrite: true });
      icons.forEach((icon, i) => gsap.to(icon, { attr: { d: SHAPES[i === highlighted ? (i + 1) % SHAPES.length : i] }, duration: motion.matches ? 0 : .8, ease: "power2.inOut", overwrite: true }));
      positioned.current = true;
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(grid);
    motion.addEventListener("change", update);
    return () => { observer.disconnect(); motion.removeEventListener("change", update); gsap.killTweensOf([glow, ...icons]); };
  }, [highlighted]);

  return <section id="plans" className={styles.plansSection} data-nav-tone="light" aria-labelledby="plans-title">
    <div className={styles.sectionTop}><span className={styles.sectionIndex}>[ ROOM TO GROW ]</span><span className={styles.planPreviewTag}>SUBSCRIPTION PREVIEW</span></div>
    <h2 id="plans-title" className={styles.sectionTitle} data-scroll-fill>A plan for every<br /><em>curious mind.</em></h2>
    <p className={styles.sectionDescription}>Start with a question. Make room for what comes next.</p>
    <div ref={gridRef} className={styles.plansGrid} onMouseLeave={() => setHovered(null)}>
      <div className={styles.planGlow} data-plan-glow aria-hidden="true" />
      {PLANS.map((plan, i) => <article key={plan.name} className={styles.planCard} data-plan-card data-highlighted={i === highlighted} data-selected={i === selected} style={{ borderRadius: CORNERS[i] }}
        onMouseEnter={() => setHovered(i)} onFocusCapture={() => setFocused(i)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null); }}
        onPointerMove={event => {
          if (event.pointerType === "touch") return;
          const card = event.currentTarget;
          const bounds = card.getBoundingClientRect();
          const x = Math.min(1, Math.max(0, (event.clientX - bounds.left) / Math.max(bounds.width, 1)));
          const y = Math.min(1, Math.max(0, (event.clientY - bounds.top) / Math.max(bounds.height, 1)));
          card.style.setProperty("--plan-light-x", `${x * 100}%`);
          card.style.setProperty("--plan-light-y", `${y * 100}%`);
          card.style.setProperty("--plan-tilt-x", `${(.5 - y) * 5}deg`);
          card.style.setProperty("--plan-tilt-y", `${(x - .5) * 5}deg`);
        }}
        onPointerLeave={event => { for (const property of ["--plan-light-x", "--plan-light-y", "--plan-tilt-x", "--plan-tilt-y"]) event.currentTarget.style.removeProperty(property); }}>
        <div className={styles.planCardTop}><span>{plan.label}</span><span>{selected === i ? "SELECTED" : `0${i + 1}`}</span></div>
        <svg className={styles.planSymbol} data-plan-symbol viewBox="0 0 100 100" fill="none" aria-hidden="true"><ellipse cx="50" cy="50" rx="49" ry="20" stroke="currentColor" strokeOpacity=".3" transform="rotate(-35 50 50)" /><path data-plan-morph d={SHAPES[i]} fill="currentColor" /><circle cx="50" cy="50" r="14" fill="#0a2348" /></svg>
        <h3>{plan.name}</h3><p className={styles.planDescription}>{plan.description}</p>
        <div className={styles.planPrice}>Coming soon<span>Pricing to be announced</span></div>
        <p className={styles.planFocusLabel}>DESIGNED AROUND</p>
        <ul>{plan.focus.map(item => <li key={item}><Check size={13} aria-hidden="true" />{item}</li>)}</ul>
        <button type="button" aria-pressed={selected === i} aria-controls="plan-details" onClick={() => setSelected(i)}>Preview {plan.name}<ArrowUpRight size={16} aria-hidden="true" /></button>
      </article>)}
    </div>
    <div id="plan-details" className={styles.planDetails} role="status" aria-live="polite" aria-atomic="true"><span>{PLANS[selected].name}<ArrowUpRight size={15} aria-hidden="true" /></span><p>{PLANS[selected].detail}</p></div>
    <details className={styles.planComparison}>
      <summary><span>Find your fit <small>Compare the proposed plans</small></span><Plus size={18} aria-hidden="true" /></summary>
      <div className={styles.planTableScroll} role="region" aria-label="Proposed subscription plan comparison" tabIndex={0}><table>
        <caption className="sr-only">Proposed plan focus and availability. Final inclusions are not yet confirmed.</caption>
        <thead><tr><th scope="col">At a glance</th>{PLANS.map(plan => <th key={plan.name} scope="col">{plan.name}</th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">Best suited to</th><td>Independent exploration</td><td>Thesis and sustained research</td><td>Labs and research groups</td></tr>
          <tr><th scope="row">Starting point</th><td>Your next research question</td><td>A literature corpus to investigate</td><td>A group’s research requirements</td></tr>
          <tr><th scope="row">Research emphasis</th>{PLANS.map(plan => <td key={plan.name}>{plan.focus[0]}</td>)}</tr>
          <tr><th scope="row">Availability</th>{PLANS.map(plan => <td key={plan.name}><span className={styles.planComingSoon}>Coming soon</span></td>)}</tr>
        </tbody>
      </table></div>
    </details>
    <p className={styles.planNote}>Plan preview. Pricing and final inclusions will be confirmed before subscriptions open.</p>
  </section>;
}
