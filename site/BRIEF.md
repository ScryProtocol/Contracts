Build a polished, production-quality single-page marketing/landing website for **dojo**, and DO IT USING THE DOJO GRAPH ITSELF for the design decisions. This is the whole point — exercise dojo's frontend-design nodes end to end.

## What dojo is (the subject — write real copy from this, don't invent features)
dojo is a **local, zero-dependency agent knowledge + skill graph**: 686 nodes across ~70 ecosystems (git, shell, python, node, sql, kubernetes, docker, github, anthropic, ethereum, rust, go, frontend, tailwind, …). Each node is current, specific, runnable knowledge an agent needs — not a frozen training-cutoff guess. The loop is **search → learn → plan → run**:
- `dojo search "<goal>"` — ranked nodes in plain English
- `dojo learn <uri>` — the full node (sections, scripts, context-token cost)
- `dojo plan "<goal>"` — one shot: search → resolve deps → what to install/run
- `dojo run <uri> -- <args>` — execute a skill's script directly
It is also available as an **MCP server** and a **REST API + web UI** (`dojo serve`). Audience: engineers and AI agents. The page's single job: make a developer immediately get what dojo is and want to try `dojo search`.

## MANDATORY workflow — use dojo to design this (do these, in order, for real)
1. Run `dojo learn frontend/design-direction`. Read the catalog and **pick ONE direction** that genuinely fits a precise developer-tool / knowledge-graph brand. In a CSS comment at the top of your stylesheet, name the direction and justify the choice in 1–2 sentences. Do NOT default to a purple gradient, to cream+serif+terracotta, or to near-black+acid-green.
2. Run `dojo run frontend/design-tokens -- --direction <your-choice>` (optionally `--hue <n>` to make the accent yours). Use the emitted CSS custom properties as the site's token system — reference `--color-*`, `--text-*`, `--space-*`, `--radius-*`, `--shadow-*`, `--ease`, etc. Do not invent ad-hoc colors or spacing outside the scale.
3. Also skim `dojo learn frontend/design` for the principles (hierarchy, composition, type, depth, polish) and apply them.
4. Build the site (see deliverables). The **hero is a thesis**: open with the most characteristic thing in dojo's world — e.g. a realistic terminal showing `dojo search` → ranked results, or the search→learn→plan→run loop made visual. NOT a generic big-number-over-three-identical-cards layout. Break symmetry; establish a clear look-order.
5. When the page is built, run `dojo run frontend/design-review -- /workspaces/Contracts/site/index.html` and **fix every tell it flags**. Re-run until it passes (`--strict`). Then do the human read.

## Deliverables (write to /workspaces/Contracts/site/)
- `index.html` — semantic, responsive (mobile-first), accessible. Real content/copy written from the user's side of the screen (active voice, specific, no marketing fluff, no emoji as icons — use inline SVG icons if any).
- `tokens.css` — the generated token system (the `:root` block), with the direction-choice comment at the top. Link it from index.html.
- `styles.css` — the page styles, referencing only tokens. (Inlining into index.html is also acceptable if you prefer a single file, but keep tokens.css separate so the dojo-generated system is visible.)
- Quality floor, non-negotiable: visible `:focus-visible` on every interactive element; `prefers-reduced-motion` respected; WCAG AA contrast on every text/background pair; holds up from 360px to wide desktop. Any motion should be one orchestrated, purposeful moment, not scattered effects.
- Sections to include: the hero (thesis), the search→learn→plan→run loop, what makes it different (current + runnable + zero-dependency + local), the surfaces (CLI · MCP · REST/Web), and a clear single call to action. Keep the signature element the one bold move; keep everything else quiet.

## Working notes
- `dojo` is on PATH. Work inside /workspaces/Contracts.
- This is a real build: actually run the dojo commands above, don't just describe them.
- When done, print: which direction you chose and why, the design-review result, and the final file list.
