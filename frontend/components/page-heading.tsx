import type { ReactNode } from "react";

export function PageHeading({ title, description, children }: {
  title: ReactNode;
  description: string;
  children?: ReactNode;
}) {
  return <header className="page-heading relative isolate flex items-start justify-between gap-4 pb-6">
    <div aria-hidden="true" className="pointer-events-none absolute -left-8 -top-5 -z-10 h-28 w-64 rounded-full bg-primary/[0.06] blur-3xl" />
    <div className="min-w-0">
      <h1 className="font-editorial text-4xl leading-[1.2] tracking-tight sm:text-5xl"><span className="page-heading-ink [&_em]:font-normal">{title}</span></h1>
      <p className="page-heading-caption mt-3 text-sm leading-6 text-muted-foreground sm:text-base">{description}</p>
      <div aria-hidden="true" className="page-heading-rule mt-5 h-px w-24 bg-gradient-to-r from-primary/70 to-primary/0" />
    </div>
    {children && <div className="shrink-0">{children}</div>}
  </header>;
}
