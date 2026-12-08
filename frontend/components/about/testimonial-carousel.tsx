"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Pause, Play, Quote, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";

type Testimonial = { name: string; image: string; text: string };

export function TestimonialCarousel({ testimonials = [] }: { testimonials?: Testimonial[] }) {
  const [edges, setEdges] = useState({ start: true, end: true });
  const track = useRef<HTMLDivElement>(null);
  const [autoPlay, setAutoPlay] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const slides: (Testimonial | null)[] = testimonials.length ? testimonials : [null, null, null, null];

  useEffect(() => {
    const element = track.current;
    if (!element) return;
    function measure() {
      if (!element) return;
      setEdges({ start: element.scrollLeft < 2, end: element.scrollLeft + element.clientWidth >= element.scrollWidth - 2 });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => { observer.disconnect(); element.removeEventListener("scroll", measure); };
  }, [slides.length]);

  useEffect(() => {
    if (!autoPlay || hovered || focused) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timer = window.setInterval(() => {
      const element = track.current;
      if (!element || reducedMotion.matches || document.hidden || element.scrollWidth <= element.clientWidth + 2) return;
      const step = (element.firstElementChild?.getBoundingClientRect().width ?? element.clientWidth) + 20;
      if (element.scrollLeft + element.clientWidth >= element.scrollWidth - 2) {
        element.scrollTo({ left: 0, behavior: "smooth" });
      } else {
        element.scrollBy({ left: step, behavior: "smooth" });
      }
    }, 3500);
    return () => window.clearInterval(timer);
  }, [autoPlay, hovered, focused, slides.length]);

  function move(direction: number) {
    const element = track.current;
    if (!element) return;
    const step = (element.firstElementChild?.getBoundingClientRect().width ?? element.clientWidth) + 20;
    setAutoPlay(false);
    element.scrollBy({ left: direction * step, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  return <section aria-labelledby="testimonials-heading" className="space-y-6"
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <div className="max-w-2xl">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Community voices</p>
      <h2 id="testimonials-heading" className="mt-3 font-editorial text-3xl tracking-tight sm:text-4xl">What people say about BiblioNova.</h2>
      <p className="mt-4 text-sm leading-6 text-muted-foreground">Recommendations and experiences from the research community will be added here.</p>
    </div>
    <div id="testimonials-track" ref={track} role="region" aria-roledescription="carousel" aria-label="Community testimonials" tabIndex={0}
      onPointerDown={() => setAutoPlay(false)}
      onKeyDown={event => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); move(event.key === "ArrowRight" ? 1 : -1); } }} className="flex snap-x snap-mandatory gap-5 overflow-x-auto overscroll-x-contain rounded-2xl px-1 py-3 focus-visible:outline-2 focus-visible:outline-ring">
      {slides.map((item, index) => <article key={index} aria-label={item ? `Testimonial from ${item.name}` : `Empty testimonial card ${index + 1}`} className="surface-raised flex min-h-72 w-[85%] shrink-0 snap-start flex-col rounded-2xl p-7 transition-[transform,border-color,box-shadow] duration-200 motion-safe:hover:-translate-y-1 hover:border-primary/40 motion-reduce:transition-none sm:w-[calc(50%-0.625rem)] lg:w-[calc(33.333%-0.834rem)]">
        <div className="flex items-center gap-4">
          <Avatar className="size-14">{item?.image && <AvatarImage src={item.image} alt={item.name} />}<AvatarFallback><UserRound aria-hidden="true" className="size-6 text-muted-foreground/50" /></AvatarFallback></Avatar>
          {item ? <h3 className="break-words text-sm font-semibold">{item.name}</h3> : <div className="space-y-2"><p className="text-sm text-muted-foreground/60">Name</p><p className="text-xs text-muted-foreground/50">Photo placeholder</p></div>}
        </div>
        <Quote aria-hidden="true" className="mt-7 size-6 text-primary/35" strokeWidth={1.5} />
        {item ? <blockquote className="mt-4 whitespace-pre-wrap break-words text-sm leading-7 text-muted-foreground">{item.text}</blockquote> : <div className="mt-4 flex-1 rounded-xl border border-dashed border-border p-4"><p className="text-sm text-muted-foreground/50">Recommendation text</p><p className="mt-3 text-xs leading-5 text-muted-foreground/50">Reserved for a future testimonial.</p></div>}
      </article>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-muted-foreground">{testimonials.length ? "Swipe or use the arrows to explore" : "Testimonials coming soon · Cards advance automatically"}</p>
      <div className="flex gap-2"><Button variant="outline" size="icon" aria-label={autoPlay ? "Pause testimonial carousel" : "Play testimonial carousel"} aria-controls="testimonials-track" onClick={() => setAutoPlay(value => !value)}>{autoPlay ? <Pause aria-hidden="true" className="size-4" /> : <Play aria-hidden="true" className="size-4" />}</Button><Button variant="outline" size="icon" aria-label="Previous testimonials" aria-controls="testimonials-track" disabled={edges.start} onClick={() => move(-1)}><ArrowLeft aria-hidden="true" className="size-4" /></Button><Button variant="outline" size="icon" aria-label="Next testimonials" aria-controls="testimonials-track" disabled={edges.end} onClick={() => move(1)}><ArrowRight aria-hidden="true" className="size-4" /></Button></div>
    </div>
  </section>;
}
