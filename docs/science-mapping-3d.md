# Optional 3D network view

The shared Science Mapping network viewer now offers 2D and 3D buttons. The
existing 2D Canvas renderer remains the default. Selecting 3D lazily loads
`react-force-graph-3d` (1.29.2), using Three.js/WebGL. It supports rotation,
zooming, node dragging, a hover detail panel, resizing and the existing fullscreen
control. Both renderers use the same node IDs, link endpoints, weights, cluster
colours and bounded node-radius mapping, with private mutable layout copies.

The view is a force-directed network layout, not a 3D embedding or a different
analysis result. No acquisition, Science Mapping calculation, GMM/BERTopic run or
report generation is triggered by changing dimensions. Co-occurrence, co-citation
and bibliographic-coupling views all use the shared viewer; collaboration networks
also receive the optional selector. Current data remain unchanged.

WebGL2 is checked before switching. A missing/blocked GPU context leaves the
2D map available with an explanatory message. The probe releases its temporary
context. Libraries receive fresh graph copies because force-directed renderers
mutate coordinates and link endpoints while simulating. Label text in the 3D
hover panel is rendered as React text, rather than inserted as tooltip HTML.

Validation: TypeScript, targeted ESLint and a production build passed. Unit checks
cover WebGL support failure and GPU-probe cleanup. A follow-up native Chrome check
on 21 November 2026 (Malaysia time) visibly confirmed the real 50-paper session's
co-occurrence network in both Canvas 2D and WebGL 3D, switching between those
renderers, fullscreen rendering, the cluster legend and hover details (including
“intelligent agents”, weight 33). The sampled console showed React/HMR information
without a renderer exception.

The browser connector remained unavailable, but native app access worked after
the user granted access. Native drag and scroll commands then failed with
`Computer Use server error -10005: noWindowsAvailable`, including after reconnecting
to Chrome. Rotation, node dragging and scroll zoom therefore remain unverified.
Exiting fullscreen was attempted but not confirmed, and mobile GPU interaction
was not tested. These are verification limits, not evidence of a product failure.
Details are recorded in
`artifacts/science-mapping-3d-verification-2026-11-21.json`. No data or application
code was modified during this verification; no commit, push or deployment occurred.

Library reference: [react-force-graph](https://github.com/vasturiano/react-force-graph).
