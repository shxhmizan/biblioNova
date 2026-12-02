"use client";

import { useEffect, useRef } from "react";
import styles from "@/app/landing.module.css";
import { HeroScene } from "./hero-scene";

export function InteractiveBackground() {
  const background = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const hero = background.current?.parentElement;
    if (!hero) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame: number | null = null;
    let x = 0;
    let y = 0;
    let width = 1;
    let height = 1;
    let currentX = 0;
    let currentY = 0;
    let lastTime: number | null = null;
    let following = false;

    function reset() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      lastTime = null;
      following = false;
      delete hero!.dataset.pointerActive;
      hero!.style.setProperty("--shift-x", "0px");
      hero!.style.setProperty("--shift-y", "0px");
    }

    function animate(time: number) {
      const elapsed = lastTime === null ? 1000 / 60 : Math.min(time - lastTime, 64);
      lastTime = time;
      // Time-based easing keeps the follower equally smooth at different refresh rates.
      const ease = 1 - Math.exp(-elapsed / 110);
      currentX += (x - currentX) * ease;
      currentY += (y - currentY) * ease;
      const settled = Math.hypot(x - currentX, y - currentY) < 0.1;
      if (settled) { currentX = x; currentY = y; }
      hero!.style.setProperty("--pointer-x", `${currentX}px`);
      hero!.style.setProperty("--pointer-y", `${currentY}px`);
      hero!.style.setProperty("--shift-x", `${(currentX / width - 0.5) * 56}px`);
      hero!.style.setProperty("--shift-y", `${(currentY / height - 0.5) * 40}px`);
      hero!.dataset.pointerActive = "true";
      frame = settled ? null : requestAnimationFrame(animate);
      if (settled) lastTime = null;
    }

    function move(event: PointerEvent) {
      if (reducedMotion.matches || event.pointerType === "touch" || (event.target instanceof Element && event.target.closest("a, button, input, textarea, select, [role='button']"))) { reset(); return; }
      const bounds = hero!.getBoundingClientRect();
      width = Math.max(bounds.width, 1);
      height = Math.max(bounds.height, 1);
      x = Math.max(0, Math.min(width, event.clientX - bounds.left));
      y = Math.max(0, Math.min(height, event.clientY - bounds.top));
      if (!following) { currentX = x; currentY = y; following = true; }
      if (frame !== null) return;
      frame = requestAnimationFrame(animate);
    }

    function release(event: PointerEvent) {
      if (event.pointerType !== "mouse") reset();
    }

    hero.addEventListener("pointermove", move, { passive: true });
    hero.addEventListener("pointerdown", move, { passive: true });
    hero.addEventListener("pointerleave", reset);
    hero.addEventListener("pointercancel", reset);
    hero.addEventListener("pointerup", release);
    reducedMotion.addEventListener("change", reset);
    window.addEventListener("blur", reset);
    return () => {
      reset();
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerdown", move);
      hero.removeEventListener("pointerleave", reset);
      hero.removeEventListener("pointercancel", reset);
      hero.removeEventListener("pointerup", release);
      reducedMotion.removeEventListener("change", reset);
      window.removeEventListener("blur", reset);
      for (const property of ["--pointer-x", "--pointer-y", "--shift-x", "--shift-y"]) hero.style.removeProperty(property);
    };
  }, []);

  return <div ref={background} className={styles.heroTexture} aria-hidden="true"><div className={styles.cursorLens} /><HeroScene /></div>;
}
