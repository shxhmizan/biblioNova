import Link from "next/link";
import Image from "next/image";
import { ArrowDown, ArrowUpRight, Check, FileText, ShieldCheck } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ResearchCarousel } from "@/components/landing/research-carousel";
import { ResearchArtwork } from "@/components/landing/research-artwork";
import { InteractiveBackground } from "@/components/landing/interactive-background";
import { ScrollEffects } from "@/components/landing/scroll-effects";
import { HeroMotion } from "@/components/landing/hero-motion";
import { SubscriptionPlans } from "@/components/landing/subscription-plans";
import { LandingHeader } from "@/components/landing/landing-header";
import styles from "./landing.module.css";

const CAPABILITIES = ["Literature discovery", "Science mapping", "Research intelligence", "Report generation", "Connected thinking"];
const FOOTER_LINKS = [
  { title: "Workspace", links: [["Start research", "/analyze"], ["Saved sessions", "/sessions"], ["Research reports", "/reports"]] },
  { title: "Discover", links: [["Literature", "/discover"], ["Trending papers", "/trending"], ["The bigger picture", "#perspective"]] },
  { title: "Workflow", links: [["How it works", "#workflow"], ["Report generation", "#reporting"], ["Evidence first", "#principles"]] },
  { title: "BiblioNova", links: [["About the project", "/about"], ["Subscription plans", "#plans"], ["Back to top ↑", "#hero-title"]] },
];

export default function LandingPage() {
  return (
    <div className={styles.landing} data-landing>
      <ScrollEffects />
      <LandingHeader />
      <section className={styles.hero} aria-labelledby="hero-title" data-hero data-nav-tone="dark">
        <HeroMotion />
        <InteractiveBackground />
        <main className={styles.heroContent}>
          <h1 id="hero-title" className={styles.heroTitle}><span>Discover.</span><em>Connect.</em><span>Advance.</span></h1>
          <div className={styles.heroVisual} data-hero-visual>
            <ResearchArtwork variant="hero" />
          </div>
          <div className={styles.heroBottom} data-hero-detail>
            <p className={styles.heroDescription}>Explore literature. Find connections. Build your research report.</p>
            <Link href="/analyze" className={styles.primaryCta} data-magnetic-cta><span className={styles.primaryCtaContent} data-magnetic-content>Start your research <ArrowUpRight size={24} /></span></Link>
          </div>
          <a href="#workflow" className={styles.scrollCue} aria-label="Explore the workflow"><ArrowDown size={18} /></a>
        </main>
      </section>
      <div className={styles.capabilityStrip} aria-label="Research capabilities"><div className={styles.capabilityTrack}>{[0, 1].map(copy => <div key={copy} className={styles.capabilityGroup} aria-hidden={copy === 1 ? true : undefined}>{CAPABILITIES.map(label => <span key={label}>{label}<i aria-hidden="true">✳</i></span>)}</div>)}</div></div>
      <section id="perspective" className={styles.immersiveSection} data-scroll-scene data-nav-tone="dark" aria-labelledby="perspective-title">
        <div className={styles.immersiveImage} aria-hidden="true"><Image src="/images/research-landscape.png" alt="" fill sizes="100vw" quality={85} /></div>
        <div className={styles.immersiveShade} aria-hidden="true" />
        <div className={styles.immersiveTop}><span className={styles.sectionIndex}>[ KNOWLEDGE, IN PERSPECTIVE ]</span><span className={styles.sectionIndex}>BIBLIONOVA / EXPLORE FURTHER</span></div>
        <div className={styles.immersiveCopy}><span className={styles.immersiveMark} aria-hidden="true">✳</span><h2 id="perspective-title" data-scroll-fill>A world of literature.<br /><em>A clearer perspective.</em></h2><p>Behind every paper is a possibility.<br />Connect the knowledge. Discover what comes next.</p><a href="#workflow">Explore the possibilities <ArrowDown size={18} /></a></div>
        <div className={styles.immersiveBottom}><span>CURIOUS MINDS. CONNECTED IDEAS.</span><span>Discover <i>↗</i> Connect <i>↗</i> Advance</span></div>
      </section>
      <section id="workflow" className={styles.workflow} data-nav-tone="light" aria-labelledby="workflow-title">
        <div className={styles.sectionTop}><span className={styles.sectionIndex}>[ FROM QUESTION TO CLARITY ]</span><span className={styles.sectionIndex}>ONE CONNECTED WORKSPACE</span></div>
        <h2 id="workflow-title" className={styles.sectionTitle} data-scroll-fill>Big questions.<br /><em>Clearer possibilities.</em></h2>
        <p className={styles.sectionDescription}>Follow the thread from your first paper to the bigger picture.<br />Every stage connected. Every insight yours to explore.</p>
        <ResearchCarousel />
        <div className={styles.sourceLine}><span>BRING YOUR LITERATURE. FIND YOUR PERSPECTIVE.</span><div><span>BibTeX</span><span>OpenAlex</span><span>arXiv</span></div></div>
      </section>
      <section id="reporting" className={styles.reportSection} data-nav-tone="dark" aria-labelledby="report-title">
        <div className={styles.reportCopy}><span className={styles.sectionIndex}>[ MAKE SOMETHING OF YOUR FINDINGS ]</span><h2 id="report-title" data-scroll-fill>Your research.<br /><em>Your narrative.</em></h2><p>From connected ideas to a considered report. Review the evidence, refine the narrative, and export a draft that reflects your thinking.</p><div className={styles.reportChecks}><span><Check size={15} /> Editable report drafts</span><span><Check size={15} /> Saved revisions</span><span><Check size={15} /> PDF export</span></div></div>
        <div className={styles.reportPreview} data-report-preview>
          <div className={styles.previewToolbar}><span><FileText size={14} /> Research report</span><span><span className={styles.statusDot} /> Draft saved</span></div>
          <div className={styles.paper}><div className={styles.paperMeta}>BIBLIONOVA / ILLUSTRATIVE PREVIEW <span>01 — 04</span></div><h3>A clearer view of<br /><em>what comes next.</em></h3><div className={styles.paperRule} /><span className={styles.paperLabel}>01 / RESEARCH LANDSCAPE</span><div className={styles.paperLines}><i /><i /><i /></div><div className={styles.paperChart}><ResearchArtwork variant="themes" /><div><span>Connected themes</span><p>Trace each insight back to the literature that shaped it.</p></div></div><span className={styles.paperLabel}>02 / EMERGING DIRECTIONS</span><div className={styles.paperLines}><i /><i /></div></div>
          <div className={styles.evidenceBadge}><ShieldCheck size={20} /><span>Built on evidence.<small>Shaped by you.</small></span></div>
        </div>
      </section>
      <section id="principles" className={styles.principles} data-nav-tone="light" aria-labelledby="principles-title"><div><span className={styles.sectionIndex}>[ CONFIDENCE, BY DESIGN ]</span><h2 id="principles-title" data-scroll-fill>See the thinking.<br /><em>Trust your next step.</em></h2></div><div className={styles.principleList}>{[
        ["01", "Evidence stays in view", "Explore the papers and methods behind your analysis. Your source data stays intact while you refine your report."],
        ["02", "Possibilities, with perspective", "Candidate gaps reflect your selected corpus. You decide which directions deserve a closer look."],
        ["03", "You stay the author", "Edit every section, review your saved draft, and export when you’re ready. Writing suggestions are always optional."],
      ].map(([number, title, description]) => <article key={number}><span>{number}</span><div><h3>{title}</h3><p>{description}</p></div><ArrowUpRight size={20} aria-hidden="true" /></article>)}</div></section>
      <SubscriptionPlans />
      <footer className={styles.footer} data-nav-tone="light">
        <div className={styles.footerGrid}>
          <div className={styles.footerIdentity}><Link href="/" aria-label="BiblioNova home" className={styles.brand}><BrandLogo compact /><span>BiblioNova</span></Link><p>A clearer perspective<br />on research.</p></div>
          {FOOTER_LINKS.map(group => <nav key={group.title} className={styles.footerColumn} aria-label={`${group.title} footer links`}><h3>{group.title}</h3><ul>{group.links.map(([label, href]) => <li key={label}><Link href={href}>{label}</Link></li>)}</ul></nav>)}
        </div>
        <div className={styles.footerMeta}><span>© {new Date().getFullYear()} BiblioNova</span><span>Built for curious minds.</span></div>
        <p className={styles.footerWordmark} aria-hidden="true"><span>Research</span><em>for</em><span>the curious.</span></p>
      </footer>
    </div>
  );
}
