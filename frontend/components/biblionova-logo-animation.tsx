"use client";

import Image from "next/image";
import * as React from "react";
import styles from "./biblionova-logo-animation.module.css";

const FEATURES = [
  { label: "Corpus", x: 110, y: 112, path: "M130 240 C130 180 88 166 110 112", description: "Begin with the literature you want to understand." },
  { label: "Themes", x: 390, y: 82, path: "M130 240 C145 124 298 150 390 82", description: "Explore semantic themes across the literature." },
  { label: "Mapping", x: 530, y: 143, path: "M130 240 C210 126 412 220 530 143", description: "See how research concepts connect to one another." },
  { label: "Gaps", x: 525, y: 345, path: "M130 240 C198 354 410 282 525 345", description: "Investigate candidate gaps supported by your corpus." },
  { label: "Report", x: 350, y: 386, path: "M130 240 C115 354 302 322 350 386", description: "Shape the findings into a report you can review and edit." },
  { label: "Citations", x: 110, y: 352, path: "M130 240 C80 282 142 294 110 352", description: "Understand publication patterns and citation impact." },
];

/** The five clips reconstruct the supplied PNG exactly. Only the four emblem
 * quadrants and the wordmark move; no generated replacement artwork is used. */
export function BiblioNovaLogo({ className = "", reveal = false, onLoad }: {
  className?: string;
  reveal?: boolean;
  onLoad?: () => void;
}) {
  return (
    <span className={styles.artwork + " " + className} role="img" aria-label="BiblioNova" data-reveal={reveal}>
      {["topLeft", "bottomLeft", "topRight", "bottomRight", "wordmark"].map(part => (
        <Image key={part} src="/brand/biblionova-logo.png" alt="" width={2172} height={724}
          unoptimized loading="eager" draggable={false} onLoad={onLoad}
          className={styles.logoPart + " " + styles[part]} />
      ))}
    </span>
  );
}

/** A decorative, explicitly illustrative discovery canvas. Pointer movement is
 * batched into one animation frame, and no animation loop or API is required. */
export function BiblioNovaLogoAnimation() {
  const stageRef = React.useRef<HTMLButtonElement>(null);
  const frameRef = React.useRef(0);
  const reducedMotionRef = React.useRef(false);
  const selectedRef = React.useRef(-1);
  const [ready, setReady] = React.useState(false);
  const [selected, setSelected] = React.useState(-1);
  const [hovered, setHovered] = React.useState(-1);
  const [pulse, setPulse] = React.useState(0);
  const id = React.useId();

  React.useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      reducedMotionRef.current = preference.matches;
      if (preference.matches) resetTilt();
    };
    sync();
    preference.addEventListener("change", sync);
    return () => {
      preference.removeEventListener("change", sync);
      cancelAnimationFrame(frameRef.current);
    };
  }, []);

  function resetTilt() {
    cancelAnimationFrame(frameRef.current);
    const stage = stageRef.current;
    if (!stage) return;
    stage.style.setProperty("--tilt-x", "0deg");
    stage.style.setProperty("--tilt-y", "0deg");
    stage.style.setProperty("--shift-x", "0px");
    stage.style.setProperty("--shift-y", "0px");
    stage.style.setProperty("--light-x", "50%");
    stage.style.setProperty("--light-y", "50%");
  }

  function move(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "touch") return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
    const y = Math.max(0, Math.min(1, (event.clientY - box.top) / box.height));
    const closest = FEATURES.map((feature, index) => ({ index,
      distance: Math.hypot(x * 640 - feature.x, y * 480 - feature.y),
    })).sort((a, b) => a.distance - b.distance)[0];
    setHovered(closest.distance < 82 ? closest.index : -1);
    if (reducedMotionRef.current) return;
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      const stage = stageRef.current;
      if (!stage) return;
      stage.style.setProperty("--tilt-x", (0.5 - y) * 8 + "deg");
      stage.style.setProperty("--tilt-y", (x - 0.5) * 8 + "deg");
      stage.style.setProperty("--shift-x", (x - 0.5) * 14 + "px");
      stage.style.setProperty("--shift-y", (y - 0.5) * 14 + "px");
      stage.style.setProperty("--light-x", x * 100 + "%");
      stage.style.setProperty("--light-y", y * 100 + "%");
    });
  }

  function discover(direction = 1) {
    const current = selectedRef.current;
    const next = current < 0 ? (direction > 0 ? 0 : FEATURES.length - 1)
      : (current + direction + FEATURES.length) % FEATURES.length;
    selectedRef.current = next;
    setSelected(next);
    setPulse(previous => previous + 1);
  }

  function handleKey(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      discover(event.key === "ArrowRight" ? 1 : -1);
    } else if (event.key === "Escape") {
      selectedRef.current = -1;
      setSelected(-1);
      setHovered(-1);
      resetTilt();
    }
    // Enter/Space are handled by the native button's click behavior.
  }

  return (
    <figure className={styles.figure} aria-label="Interactive BiblioNova logo animation">
      <div className={styles.heading}>
        <span className={styles.eyebrow}>A constellation of ideas</span>
        <span className={styles.interactive}><span /> Interactive</span>
      </div>
      <button ref={stageRef} type="button" className={styles.stage}
        data-ready={ready} data-pulse={pulse} data-selected={selected}
        aria-label="Explore BiblioNova research connections"
        aria-describedby={id + "-help " + id + "-status"}
        aria-keyshortcuts="Enter Space ArrowRight ArrowLeft Escape"
        onPointerMove={move} onPointerLeave={() => { resetTilt(); setHovered(-1); }}
        onPointerCancel={() => { resetTilt(); setHovered(-1); }}
        onBlur={() => { resetTilt(); setHovered(-1); }}
        onClick={() => discover()} onKeyDown={handleKey}>
        <span className={styles.paperGrid} aria-hidden="true" />
        <span className={styles.halo} aria-hidden="true" />
        <svg className={styles.connections} viewBox="0 0 640 480" aria-hidden="true">
          <ellipse cx="320" cy="240" rx="246" ry="155" className={styles.orbit} />
          {FEATURES.map((feature, index) => (
            <path key={feature.label} d={feature.path} className={styles.connection}
              data-active={index === selected || index === hovered} pathLength={1} />
          ))}
          {ready && <g key={pulse} className={styles.ripples}>
            {[0, 1, 2].map(index => <circle key={index} cx="130" cy="240" r="24"
              style={{ animationDelay: index * 0.16 + "s" }} />)}
          </g>}
        </svg>
        <span className={styles.logoTilt} aria-hidden="true">
          <BiblioNovaLogo reveal={ready} onLoad={() => setReady(true)} />
        </span>
        {FEATURES.map((feature, index) => (
          <span key={feature.label} className={styles.node} aria-hidden="true"
            data-active={index === selected || index === hovered}
            style={{ left: feature.x / 6.4 + "%", top: feature.y / 4.8 + "%",
              animationDelay: 0.65 + index * 0.09 + "s" }}>
            <span className={styles.nodeDot} /> {feature.label}
          </span>
        ))}
        <span className={styles.instruction} id={id + "-help"}>
          Move, click, or press Enter to explore
        </span>
      </button>
      <figcaption className={styles.caption} id={id + "-status"} role="status" aria-live="polite">
        <span className={styles.captionNumber}>{selected < 0 ? "✦" : "0" + (selected + 1)}</span>
        <span><strong>{selected < 0 ? "Research, connected." : FEATURES[selected].label + ", connected."}</strong>
          <span>{selected < 0 ? "A small interaction. A new perspective." : FEATURES[selected].description}</span></span>
      </figcaption>
      <span className={styles.srOnly}>Illustrative workflow connections, not results from an analyzed dataset.</span>
    </figure>
  );
}
