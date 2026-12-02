"use client";

import { useLayoutEffect } from "react";
import { gsap } from "gsap";

export function HeroMotion() {
  useLayoutEffect(() => {
    const hero = document.querySelector<HTMLElement>("[data-hero]");
    if (!hero) return;
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const title = hero.querySelector("h1");
      const visual = hero.querySelector<HTMLElement>("[data-hero-visual]");
      const words = hero.querySelectorAll("h1 > *");
      gsap.fromTo(words,
        { rotationX: 75, z: -120, y: 65, opacity: 0, transformOrigin: "50% 100%" },
        { rotationX: 0, z: 0, y: 0, opacity: 1, duration: 1.65, stagger: .16, ease: "power4.out", clearProps: "transform,opacity,transformOrigin" });
      gsap.fromTo(hero.querySelectorAll("[data-hero-detail]"),
        { y: 24, opacity: 0 },
        { y: 0, opacity: 1, duration: 1.1, delay: .55, stagger: .12, ease: "power3.out", clearProps: "transform,opacity" });
      if (!title || !visual) return;
      const tiltX = gsap.quickTo(visual, "rotationX", { duration: 1.3, ease: "power3.out" });
      const tiltY = gsap.quickTo(visual, "rotationY", { duration: 1.3, ease: "power3.out" });
      const titleX = gsap.quickTo(title, "rotationX", { duration: 1.6, ease: "power3.out" });
      const titleY = gsap.quickTo(title, "rotationY", { duration: 1.6, ease: "power3.out" });
      const cta = hero.querySelector<HTMLElement>("[data-magnetic-cta]");
      const content = cta?.querySelector<HTMLElement>("[data-magnetic-content]");
      const magnetX = content ? gsap.quickTo(content, "x", { duration: .45, ease: "power3.out" }) : null;
      const magnetY = content ? gsap.quickTo(content, "y", { duration: .45, ease: "power3.out" }) : null;
      function magneticMove(event: PointerEvent) {
        if (!cta || event.pointerType === "touch") return;
        const bounds = cta.getBoundingClientRect();
        magnetX?.(Math.max(-6, Math.min(6, ((event.clientX - bounds.left) / Math.max(bounds.width, 1) - .5) * 12)));
        magnetY?.(Math.max(-4, Math.min(4, ((event.clientY - bounds.top) / Math.max(bounds.height, 1) - .5) * 8)));
      }
      function resetMagnet() { magnetX?.(0); magnetY?.(0); }
      function move(event: PointerEvent) {
        if (event.pointerType === "touch") return;
        const bounds = hero!.getBoundingClientRect();
        const x = Math.max(-.5, Math.min(.5, (event.clientX - bounds.left) / Math.max(bounds.width, 1) - .5));
        const y = Math.max(-.5, Math.min(.5, (event.clientY - bounds.top) / Math.max(bounds.height, 1) - .5));
        tiltX(-y * 12); tiltY(x * 15);
        titleX(-y * 3); titleY(x * 4);
      }
      function reset() { tiltX(0); tiltY(0); titleX(0); titleY(0); resetMagnet(); }
      cta?.addEventListener("pointermove", magneticMove, { passive: true });
      cta?.addEventListener("pointerleave", resetMagnet);
      cta?.addEventListener("pointercancel", resetMagnet);
      hero.addEventListener("pointermove", move, { passive: true });
      hero.addEventListener("pointerleave", reset);
      hero.addEventListener("pointercancel", reset);
      window.addEventListener("blur", reset);
      return () => {
        hero.removeEventListener("pointermove", move);
        hero.removeEventListener("pointerleave", reset);
        hero.removeEventListener("pointercancel", reset);
        window.removeEventListener("blur", reset);
        cta?.removeEventListener("pointermove", magneticMove);
        cta?.removeEventListener("pointerleave", resetMagnet);
        cta?.removeEventListener("pointercancel", resetMagnet);
        for (const tween of [tiltX, tiltY, titleX, titleY, magnetX, magnetY]) tween?.tween.kill();
      };
    }, hero);
    return () => media.revert();
  }, []);
  return null;
}
