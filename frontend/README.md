This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
# Reviewed research reports

After a completed analysis, use **Generate report** on the results page. The backend prepares a deterministic draft from persisted session metadata and specialist results; it does not rerun the LangGraph/MCP analysis or call an LLM. The editor autosaves with an optimistic `revision` field, so a conflicting second tab is asked to reload rather than silently overwriting the saved draft. Export renders and caches the exact saved revision; reopening the editor remains possible after export.

`backend/alembic upgrade head` installs the report-draft columns. The optional **Improve writing** action makes one OpenRouter request only when clicked. It returns a suggestion for the user to accept or discard, so manual editing and PDF export work without an API key.

## Bibliometric visual data

Keyword nodes use document frequency: a normalized keyword is counted at most once in each record and multiword phrases are preserved. Co-occurrence edges retain `raw_cooccurrence` and expose association strength, `raw_ij / (document_frequency_i * document_frequency_j)`, separately; raw counts remain the user-facing evidence. The network uses one bounded radius function for circles, collision spacing, and pointer targets, while labels maintain a readable screen-space size as the viewer zooms.

The keyword overview uses actual document-frequency terms, falling back to the retained keyword-network node counts for older analyses. If neither exists, it displays the saved cluster-label terms with an explicit **cluster prominence** label rather than claiming they are document frequencies. Alphabetical keyword position never affects prominence. It does not invent additional terms or rerun analysis.

Clouds pack horizontal text into maximal empty rectangles, search for the largest fitting font scale, centre the occupied bounds, and use a shorter canvas for small vocabularies. Layout uses the loaded application font, updates on resize, and reports omitted terms. Frequency-to-font scaling is square root, with a 12px minimum and a 240px ceiling. A four-pixel box gap prevents overlap. No new dependencies or LLM calls are required.

Run the focused layout regressions with `node --test lib/word-cloud-layout.test.mjs` from `frontend/`. They cover sparse and dense vocabularies, responsive bounds, collisions, deterministic placement, invalid input, and preservation of counts.

## Interactive BiblioNova logo

The landing page uses `BiblioNovaLogoAnimation` from `components/biblionova-logo-animation.tsx` and its scoped CSS module. Its original PNG is stored at `public/brand/biblionova-logo.png`. The emblem unfolds from four clipped regions of that same image, followed by the wordmark and illustrative research connections. The static `BiblioNovaLogo` export can be reused without the animation.

Move the pointer over the canvas for a subtle tilt and connection highlights. Click/tap, Enter, or Space sends a finite discovery pulse and cycles the descriptive workflow focus. Left/right arrows cycle it directly; Escape clears it. Touch scrolling remains available. The primary workspace link continues to open `/analyze`.

All entrance and pulse animations stop after they finish; there is no perpetual animation loop. Pointer writes are batched through `requestAnimationFrame`. Both the CSS and the event handler respect the operating system's reduced-motion preference, including preference changes after load. With reduced motion, the logo remains fully visible and interaction changes only the selected connection and description. No packages, LLM calls, analysis sessions, or external requests were added. Connections are illustrative rather than analysis results.

A buildless version is available at `/brand/animation-preview/index.html` on the same development server. Its HTML, stylesheet, script, and original logo are self-contained and can be reused without Next.js.

## Paper search limits

The result-limit field accepts whole numbers from 5 to 40,000, with optional presets. This is a requested ceiling, not a guaranteed corpus size. OpenAlex uses supported 100-record pages within its 10,000-record basic search window; arXiv uses pages of up to 2,000 within its 30,000-record window, spacing requests by at least three seconds. Unused source quota is reallocated where possible. Deduplication, source availability, and exhausted results can reduce the final count; successfully retrieved pages are retained when a later page fails.

Large searches remain synchronous and can take several minutes. MCP calls allow longer retrieval/parsing, but deployment proxy timeouts may impose a shorter limit. The review UI renders 25 papers per page; raw BibTeX preview is bounded, while download contains the complete selected corpus. Full analysis performance at the 40,000-paper retrieval limit has not been benchmarked.
