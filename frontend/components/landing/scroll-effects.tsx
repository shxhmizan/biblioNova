"use client";

import { useEffect } from "react";
import { gsap } from "gsap";
import styles from "@/app/landing.module.css";

export function ScrollEffects() {
  useEffect(() => {
    const root = document.querySelector("[data-landing]");
    if (!root) return;
    const viewport = document.documentElement;
    const hadSnapClass = viewport.classList.contains(styles.snapViewport);
    viewport.classList.add(styles.snapViewport);
    const headings = root.querySelectorAll<HTMLElement>("[data-scroll-fill]");
    const scene = root.querySelector<HTMLElement>("[data-scroll-scene]");
    const preview = root.querySelector<HTMLElement>("[data-report-preview]");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame: number | null = null;
    let initialized = false;
    const fillTargets = new Map<HTMLElement, number>();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    function update() {
      frame = null;
      const viewport = Math.max(window.innerHeight, 1);
      for (const heading of headings) {
        const progress = motion.matches ? 1 : clamp((viewport * .9 - heading.getBoundingClientRect().top) / (viewport * .5));
        const fill = progress * 100;
        if (!initialized || motion.matches) {
          gsap.killTweensOf(heading, "--text-fill");
          heading.style.setProperty("--text-fill", `${fill}%`);
        } else if (fillTargets.get(heading) !== fill) {
          gsap.to(heading, { "--text-fill": `${fill}%`, duration: 2.6, ease: "power1.out", overwrite: "auto" });
        }
        fillTargets.set(heading, fill);
      }
      initialized = true;
      if (scene) {
        const bounds = scene.getBoundingClientRect();
        const progress = clamp((viewport - bounds.top) / (viewport + bounds.height));
        const entry = motion.matches ? 1 : clamp((viewport - bounds.top) / viewport);
        scene.style.setProperty("--scene-blur", motion.matches ? "0px" : `${progress * 9}px`);
        scene.style.setProperty("--scene-y", motion.matches ? "0px" : `${(progress - .5) * 90}px`);
        scene.style.setProperty("--scene-inset", `${(1 - entry) * 28}px`);
        scene.style.setProperty("--scene-radius", `${(1 - entry) * 90}px`);
      }
    }
    function schedule() { if (frame === null) frame = requestAnimationFrame(update); }
    function tilt(event: PointerEvent) {
      if (!preview || motion.matches || event.pointerType === "touch") return;
      const bounds = preview.getBoundingClientRect();
      const x = clamp((event.clientX - bounds.left) / Math.max(bounds.width, 1));
      const y = clamp((event.clientY - bounds.top) / Math.max(bounds.height, 1));
      preview.style.setProperty("--report-tilt-x", `${(.5 - y) * 5}deg`);
      preview.style.setProperty("--report-tilt-y", `${(x - .5) * 7}deg`);
      preview.style.setProperty("--report-light", `${x * 100}%`);
    }
    function resetTilt() {
      for (const property of ["--report-tilt-x", "--report-tilt-y", "--report-light"]) preview?.style.removeProperty(property);
    }
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    motion.addEventListener("change", schedule);
    motion.addEventListener("change", resetTilt);
    preview?.addEventListener("pointermove", tilt, { passive: true });
    preview?.addEventListener("pointerleave", resetTilt);
    return () => {
      if (!hadSnapClass) viewport.classList.remove(styles.snapViewport);
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      motion.removeEventListener("change", schedule);
      motion.removeEventListener("change", resetTilt);
      preview?.removeEventListener("pointermove", tilt);
      preview?.removeEventListener("pointerleave", resetTilt);
      resetTilt();
      headings.forEach(heading => gsap.killTweensOf(heading, "--text-fill"));
    };
  }, []);
  return null;
}
