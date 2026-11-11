import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { ArrowRight, CheckCircle2, GitBranch, PenLine, Search, ShieldCheck, Sparkles } from "lucide-react";
import { LinkButton } from "@/components/link-button";
import { BiblioNovaLogoAnimation } from "@/components/biblionova-logo-animation";

const STEPS = [
  [Search, "Find or bring a corpus", "Search OpenAlex and arXiv, or upload the BibTeX collection you already trust."],
  [GitBranch, "Analyse what matters", "The Coordinator activates only the bibliometric, mapping, and text-mining specialists your question needs."],
  [PenLine, "Review before export", "Edit a revision-safe report draft, choose its sections, then export the exact saved PDF."],
];
const PRINCIPLES = ["Analysis data remains unchanged while narrative reports are edited.", "Candidate gaps are labelled as corpus-supported, not exhaustive field claims.", "Writing suggestions are optional; manual editing and PDF export work without an LLM key."];

export default function LandingPage() {
  return <div className="app-canvas min-h-svh overflow-hidden">
    <header className="mx-auto flex max-w-[1440px] items-center justify-between px-5 py-5 sm:px-8 lg:px-12">
      <Link href="/" aria-label="BiblioNova home" className="inline-flex items-center justify-center rounded-md p-1 focus-visible:outline-2 focus-visible:outline-ring"><BrandLogo compact className="[&>svg]:h-7 [&>svg]:w-8" /></Link>
    </header>
    <main>
      <section className="mx-auto grid max-w-[1440px] gap-12 px-5 pb-20 pt-12 sm:px-8 lg:grid-cols-[1fr_.9fr] lg:items-center lg:px-12 lg:py-24">
        <div className="max-w-3xl"><span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-card/70 px-3 py-1.5 text-[11px] font-semibold tracking-[.13em] text-primary uppercase"><Sparkles className="size-3.5" /> Adaptive bibliometrics</span><h1 className="mt-7 text-5xl font-semibold leading-[.98] tracking-[-.055em] text-balance sm:text-6xl lg:text-7xl">Move from a research question to a report you can stand behind.</h1><p className="mt-7 max-w-2xl text-lg leading-8 text-muted-foreground">BiblioNova turns a curated literature corpus into transparent analysis, mapped themes, candidate gaps, and an editable research report—without making the workflow a black box.</p><div className="mt-9 flex flex-wrap gap-3"><LinkButton href="/analyze" size="lg" className="h-12 rounded-xl px-5">Start a research workspace <ArrowRight className="size-4" /></LinkButton><a className="inline-flex h-12 items-center px-3 text-sm font-medium text-muted-foreground hover:text-foreground" href="#workflow">See the workflow →</a></div><div className="mt-10 flex flex-wrap gap-5 text-sm text-muted-foreground"><span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-primary" /> BibTeX and selected search records</span><span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-primary" /> Revision-safe reporting</span></div></div>
        <div className="mx-auto w-full max-w-xl"><BiblioNovaLogoAnimation /></div>
      </section>
      <section id="workflow" className="border-y border-border/70 bg-card/35 px-5 py-20 sm:px-8 lg:px-12"><div className="mx-auto max-w-[1344px]"><p className="text-xs font-semibold tracking-[.16em] text-primary uppercase">A considered workflow</p><div className="mb-10 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><h2 className="mt-3 text-3xl font-semibold tracking-[-.04em]">Evidence first. Narrative second.</h2><p className="max-w-md text-sm leading-6 text-muted-foreground">The workspace makes clear what the corpus shows, which methods ran, and what you decide to write.</p></div><div className="grid gap-4 md:grid-cols-3">{STEPS.map(([Icon, title, text], i) => <article key={title as string} className="surface-raised relative rounded-2xl p-6"><span className="absolute right-6 top-6 font-mono text-xs text-muted-foreground">0{i + 1}</span><span className="mb-8 flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="size-5" /></span><h3 className="text-lg font-semibold">{title as string}</h3><p className="mt-3 text-sm leading-6 text-muted-foreground">{text as string}</p></article>)}</div></div></section>
      <section id="trust" className="mx-auto grid max-w-[1344px] gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[.8fr_1.2fr] lg:px-12"><div><p className="text-xs font-semibold tracking-[.16em] text-primary uppercase">Grounded by design</p><h2 className="mt-3 text-3xl font-semibold tracking-[-.04em]">Useful research software should show its working.</h2></div><div className="grid gap-3">{PRINCIPLES.map(p => <div key={p} className="flex gap-4 rounded-xl border border-border/70 bg-card/60 p-4"><span className="mt-.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><ShieldCheck className="size-4" /></span><p className="text-sm leading-6 text-muted-foreground">{p}</p></div>)}</div></section>
    </main><footer className="border-t border-border/70 px-5 py-7 text-center text-xs text-muted-foreground"><span className="mb-3 flex justify-center"><BrandLogo /></span>A research workspace for transparent bibliometric inquiry</footer>
  </div>;
}
