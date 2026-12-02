import Link from "next/link";
import { ArrowLeft, Bookmark, ChartNoAxesCombined, FileText, Sparkles } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { AuthForm } from "./auth-form";

export function AuthPage({ mode, next }: { mode: "login" | "signup"; next?: string }) {
  return <main className="app-canvas grid min-h-svh lg:grid-cols-2">
    <section className="relative hidden overflow-hidden border-r border-border bg-sidebar p-12 lg:flex lg:flex-col xl:p-16">
      <Link href="/" aria-label="BiblioNova home"><BrandLogo /></Link>
      <div className="relative my-auto py-16">
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary"><Sparkles className="size-3.5" /> A home for your research</span>
        <h2 className="mt-7 max-w-lg text-5xl leading-[1.12] font-semibold tracking-[-.045em] xl:text-6xl">Good questions<br />deserve a<br /><span className="text-primary">lasting workspace.</span></h2>
        <p className="mt-6 max-w-sm text-base leading-7 text-muted-foreground">Bring your literature together. Follow the evidence. Keep every discovery within reach.</p>
        <div className="mt-10 grid max-w-md gap-3">{[[Bookmark, "A private library of your analyses"], [ChartNoAxesCombined, "Results you can return to"], [FileText, "Reports that grow with your research"]].map(([Icon, text]) => {
          const Symbol = Icon as typeof Bookmark;
          return <div key={text as string} className="surface-raised flex items-center gap-3 rounded-xl p-4 text-sm"><span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><Symbol className="size-4" /></span>{text as string}</div>;
        })}</div>
      </div>
      <p className="text-xs text-muted-foreground">Transparent analysis. Thoughtful research.</p>
    </section>
    <section className="flex min-h-svh flex-col px-6 py-7 sm:px-12">
      <Link href="/" className="inline-flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Back to BiblioNova</Link>
      <div className="mx-auto my-auto w-full max-w-sm py-12"><AuthForm initialMode={mode} next={next} /></div>
      <p className="text-center text-xs leading-6 text-muted-foreground">Your saved sessions are private to your account.</p>
    </section>
  </main>;
}
