# Dojo — Product & Technical Specification

> **道 / DOJO** — A universal knowledge layer for AI agents.
> Discoverable, composable, hierarchical units of capability. Realtime, specific knowledge for how agents do what they need to do.
> `slashdojo.com` · `github.com/theslashdojo/dojo`


## 1. Summary

Dojo is a **public graph of skills and knowledge** that any AI agent — any model, any framework — can query, learn from, and execute. It replaces the current state of the world (every framework patching around training-cutoff staleness with bespoke skill files, hand-wired tools, and siloed registries) with **one shared substrate**.

Three layers over **one primitive (the node):**

| Layer | One-liner | Analogy |
|---|---|---|
| **一 Registry** | Install, run, version, bundle executable skills | npm for agent skills |
| **二 Knowledge** | Rich, addressable, interlinked markdown | Obsidian / a wiki for agent minds |
| **三 Discovery** | Natural-language resolution + graph traversal | Agent-native search |

The atomic unit is a **node**, defined by a single file — `CONTEXT.md` — validated against a public schema. Agents do not read flat documentation; they **search → resolve → learn → traverse → install/run**.

---

## 2. Problem & Goals

### 2.1 Problem
- Every agent is **frozen at its training cutoff**. If it wasn't in the training set, the agent doesn't know it.
- Each platform patches around this with bespoke skill files, hand-wired tools, and custom registries — **none of which compose**.
- Result: **N² integrations** (every framework × every capability, rebuilt in a silo) and **0 shared substrate** (no wiki, no discovery layer for agents).
- Today's bad options: retrain, hand-write the skill, or hope the model hallucinates correctly.

### 2.2 Goals
1. **One graph, every agent.** A single substrate queryable by any model/framework.
2. **Capability without retraining.** "I don't know how" → "done" in one resolve+install flow.
3. **Composable.** Skills bundle into any runtime (Codex, Claude, local Llama, custom agents).
4. **Knowledge ≠ package manager.** Long-form, addressable, interlinked knowledge — not just artifacts.
5. **Agent-native discovery.** English in, ranked executable nodes out. No schema, no enum required from the caller.
6. **Open core.** Registry is MIT, free, and open forever.

### 2.3 Non-goals (v1)
- Not a model host or inference provider ("local Llama and frontier GPT, **same substrate**" — Dojo is model-agnostic, not a model).
- Not a replacement for MCP/Claude Skills/OpenAI tools — Dojo **indexes and unifies** these formats; "the shape is right, the registry is missing."
- Not a closed, per-framework loop.

---

## 3. Core Concept — The Node Graph

> Every capability is a node. Every node is linked. Agents traverse; they don't read flat docs.

- **Nodes** are hierarchical, addressable units identified by a **URI** (path-like): `frontend/react`, `ethereum/uniswap-v3/swap`.
- **Edges** are typed links between nodes: containment (tree), wiki-links (`[[URI]]`), embeds (`{{URI}}`), and curated reading paths (`→ route`).
- The registry **computes the backlink graph automatically** — every node knows what links *to* it, not just what it links *from*.
- Traversal primitives the agent uses: **search → resolve → learn → follow links → install**.

### 3.1 Five node types, one manifest

| Glyph | Type | Definition | Examples | Executable? |
|---|---|---|---|---|
| 界 | **ecosystem** | A broad domain root — the trunk of a tree | `openai` · `aws` · `ethereum` · `frontend` | No (organizational) |
| 規 | **standard** | A protocol, spec, or convention | `rest` · `oauth2` · `erc-20` | No |
| 技 | **skill** | Concrete executable capability; has scripts an agent can run | `deploy` · `query` · `swap` · `frontend/react` | **Yes** |
| 知 | **context** | Wiki-like knowledge: guides, glossaries, references | `rate-limits` · `models` · `frontend/css` | No |
| 派 | **sub** | A specialized variant of a skill | `deploy-preview` · `stream` | Yes (inherits skill) |

All five are **defined by one file — `CONTEXT.md`** — validated against a public schema.
 Skills have SKILL.md https://github.com/agentskills/agentskills

### Tree
The tree can be as simple as a single node or a deep tree with many layers of sub-nodes for specific tools, APIs, or workflows within the ecosystem. Nodes can be nesting is flexible with these constraints:
- A `sub` must have a `skill` parent.
- Firebase is a `ecosystem` with children like `auth`, `firestore`, etc.
### Tree
The tree can be as simple as a single node or a deep tree with many layers of sub-nodes for specific tools, APIs, or workflows within the ecosystem. Nodes can be nesting is flexible with these constraints:
- A `sub` must have a `skill` parent.

- google cloud/firebase/
  - context.md
  - SKILL.md
  - scripts/
    - example.js
  - references/
    - api-reference.md
  - auth/
    - context.md
    - SKILL.md
    - scripts/
      - auth-example.js
    - references/
      - auth-api.md
  -- firestore/
    -- context.md
    -- SKILL.md
    -- scripts/
      - firestore-example.js
    -- references/
      - firestore-api.md
    -- rules/
      -- context.md
    -- security/
        -- context.md
        -- SKILL.md
        -- scripts/
          -- security-example.js
        -- references/
          -- security-api.md

---

## 4. The `CONTEXT.md` Manifest

A node is a single Markdown file with structured front matter + a long-form body. (The deck mandates "one file — `node.md` — validated against a public schema"; the field set below is the spec's proposed schema, inferred from every example shown across slides 7–10.)

### 4.1 Proposed schema (front matter)

```yaml
---
uri: frontend/react            # canonical hierarchical id (required, unique)
type: skill                    # ecosystem | standard | skill | context | sub
version: 1.4.0                 # semver (required for skill/sub)
title: React
summary: >                     # one-line, used in search results / learn preview
  Build React components: hooks, context, server components, and common patterns.
aliases: [reactjs, react.js]   # alternate names resolvable by search
deps:                          # other nodes required to install/run this one
  - frontend/css
  - frontend/state
  - frontend/testing
scripts:                       # executable entrypoints (skill/sub only)
  - scaffold.sh
  - lint.sh
  - test.sh
reading_path:                  # curated cross-sibling routes (ordered)
  - frontend/css#tailwind      # "style it"
  - frontend/state#zustand     # "client state"
  - frontend/testing#component # "test it"
---
```

### 4.2 Body (long-form markdown)

The body carries the knowledge. It supports **addressable sections** and four link/embed primitives:

| Syntax | Meaning |
|---|---|
| `[[URI]]` | **Wiki-link** another node inline |
| `{{URI}}` | **Embed** another node's context in place (inline reference embed) |
| `#section` | Fetch / address a **specific section** of a node (e.g. `frontend/react#hooks`) |
| `→ route` | A **curated reading path** the agent follows |

Example body (from the `frontend` ecosystem node, slide 9):

```markdown
# Frontend Ecosystem
TypeScript-first, server + client.

## Agent Jobs
- build components → [[frontend/react]]
- style interfaces → [[frontend/css]]
- manage state     → [[frontend/state]]
- ensure a11y      → [[frontend/accessibility]]
- bundle prod      → [[frontend/bundling]]
```

### 4.3 Sections

A node exposes named, individually-fetchable sections. Example — `frontend/'

```
→ #components-jsx     Components and JSX
→ #hooks              useState, useEffect, custom
→ #context            Providers + consumers
→ #server-components  RSC boundary, async data
→ #patterns           Compound, render props, slots
```

### 4.4 Manifest invariants
- `uri` is globally unique and path-hierarchical; the leftmost segment is an `ecosystem`.
- `type` determines required fields: `skill`/`sub` require `version` + `scripts`, https://github.com/agentskills/agentskills; `context`/`standard`/`ecosystem` are knowledge/organizational and need none. 
- `sub` nodes declare the skill they specialize (proposed `extends:` field — deck shows the concept "a specialized variant of a skill" but not the field name → **gap to confirm**).
- Validation runs against a **public JSON Schema** so any author/agent can validate offline before publishing.

---

## 5. Knowledge Layer (二)

> More than a package manager.

- Every node carries **long-form markdown** with **addressable sections**, **wiki-links** to other nodes, **inline reference embeds**, and **aliases**.
- The registry **computes the backlink graph automatically** — bi-directional link awareness across the whole graph.
- **Reading paths** turn a single node into a guided curriculum across siblings ("teach the agent *how*, not just *where*").

This is what differentiates Dojo from npm/Hugging Face/MCP registries: it is **graph-native** and carries a real **knowledge layer**, not just artifacts + READMEs.

---

## 6. Registry Layer (一)

> The npm for agent skills. Every node is a portable, executable package with a manifest, scripts, and dependencies.

Capabilities: **install · run · version · bundle**.

- **Versioning:** semver per skill/sub (`frontend/react @ 1.4.0`).
- **Dependency resolution:** installing a node pulls its `deps` + reading-path nodes. Example resolve (slide 10):
  ```
  $ dojo install frontend/react ~/.codex/skills
  resolving
  frontend/react @ 1.4.0 + deps
  frontend/css, frontend/state, frontend/testing + path
  6 sections · 4 linked skills · 3 scripts
  ✓ installed 24 files · 14.2 KB ready to run
  ```
- **Portability:** installs into any runtime target dir — `~/.codex/skills`, Claude skills dir, a local Llama, a custom agent.
- **Bundling:** package a node + its transitive graph into a single runnable unit ("bundle → run → done").

---

## 7. Discovery Layer (三)

> Agent-native search. Natural-language resolution, graph traversal, learn-then-do flows.

The canonical agent loop is **SEARCH → LEARN → EXPLORE → INSTALL → DONE.**

### 7.1 Search — "Ask in English. Get ranked nodes."
No schema, no enum. Returns ranked candidates across ecosystems, skills, and context by **semantic fit**.

```
$ dojo search "build a frontend"
99 results
- frontend                 [ecosystem] 92%
- frontend/react           [skill]     88%
- frontend/bundling        [skill]     85%
- vite                     [ecosystem] 82%
- vite/build               [skill]     82%
- frontend/css             [context]   80%
- frontend/accessibility   [context]   78%
- frontend/testing         [skill]     76%
```

Each result carries `{ uri, type, score }`.

### 7.2 Learn — "Preview the top hit."
`dojo learn <uri>` returns the **full node**: summary, body, sections, and (for ecosystems) an **agent-jobs map** with wiki-links to every child node.

### 7.3 Explore — "The full node, not a README."
- `dojo tree <uri>` shows containment:
  ```
  $ dojo tree frontend
  frontend [ecosystem]
  ├─ frontend/accessibility [context]
  ├─ frontend/bundling      [skill]
  ├─ frontend/css           [context]
  ├─ frontend/react         [skill] ★ target
  ├─ frontend/state         [skill]
  └─ frontend/testing       [skill]
  ```
- `dojo learn <uri>` on a leaf returns body + sections + reading path + scripts.

### 7.4 Install — "Deps resolved. Scripts ready."
One command drops the skill + dependencies into any runtime (see §6). **"Every skill the graph learns, every agent inherits — instantly."**

### 7.5 The headline flow
```
$ dojo search "swap eth to usdc on uniswap v3"
→ ethereum/uniswap-v3/swap
→ bundle → run → done
```

---

## 8. Interface Surfaces — REST + CLI + SDK

> "REST + CLI + SDK, all shipping today."

### 8.1 REST API (`/v1`)
Confirmed from the deck: `GET /v1/learn/<uri>`. Example response shape (slide 8):

```
GET /v1/learn/frontend/react
frontend/react  Build React components.
Sections    → #components-jsx → #hooks → #context
Reading path → react#hooks → state#atoms
```

Proposed full v1 surface (extrapolated from the CLI verbs — **confirm against implementation**):

| Method & Path | Purpose | Returns |
|---|---|---|
| `GET /v1/search?q=<text>&limit=<n>` | Semantic search | ranked `[{uri,type,score,summary}]` |
| `GET /v1/learn/<uri>` | Full node (body, sections, reading path, scripts) | node document |
| `GET /v1/learn/<uri>#<section>` | Single addressable section | section markdown |
| `GET /v1/tree/<uri>` | Containment subtree | node tree |
| `GET /v1/node/<uri>/backlinks` | Computed inbound links | `[uri]` |
| `GET /v1/resolve/<uri>` | Dependency + reading-path closure | install manifest |
| `POST /v1/publish` | Publish/version a node (post-auth, Q3 '26) | node receipt |

### 8.2 CLI (`dojo`)
Confirmed verbs: `search` · `learn` · `tree` · `install`. Implied: `bundle` · `run` · `publish`.

```
dojo search "<natural language>"      # ranked nodes
dojo learn  <uri>[#section]           # full node / section
dojo tree   <uri>                     # containment tree
dojo install <uri> <target-dir>       # resolve deps + drop files
dojo bundle <uri>                     # package node + graph into runnable unit
dojo run    <uri> [-- args]           # execute a skill's script(s)   (implied)
dojo publish <path>                   # publish a node.md              (Q3 '26)
```

### 8.3 SDK
Programmatic parity with the CLI/REST for embedding the loop inside an agent runtime (`search → learn → resolve → install/run`). Language(s) unspecified in deck → **gap**.

---

## 9. Architecture (proposed)

The deck names the components ("Registry, SDK, CLI, Web UI live") but not the internals. Proposed shape:

```
            ┌─────────────────────────────────────────────┐
            │                   Clients                    │
            │   Agents · CLI · Web UI · 3rd-party SDKs      │
            └───────────────┬─────────────────────────────┘
                            │  REST /v1  (search, learn, tree, resolve, publish)
            ┌───────────────▼─────────────────────────────┐
            │                Dojo Service                  │
            │  ┌─────────────┐ ┌──────────────┐ ┌────────┐ │
            │  │  Discovery  │ │   Registry   │ │Knowledge│ │
            │  │ semantic    │ │ versions,    │ │ md body,│ │
            │  │ search +    │ │ deps, bundle,│ │ sections,│ │
            │  │ resolution  │ │ install plan │ │ backlinks│ │
            │  └─────────────┘ └──────────────┘ └────────┘ │
            └───────────────┬─────────────────────────────┘
                            │
            ┌───────────────▼─────────────────────────────┐
            │   Node Graph Store                            │
            │   node.md docs + computed backlink/edge index │
            │   + vector index for semantic search          │
            └──────────────────────────────────────────────┘
```

Key components:
- **Ingest/validate:** parse `node.md`, validate vs public schema, extract links (`[[ ]]`, `{{ }}`, `#`, `→`).
- **Graph index:** containment + wiki-links + embeds + reading paths; **auto-computed backlinks**.
- **Search index:** semantic/vector index over summaries + bodies for English-query resolution.
- **Resolver:** transitive `deps` + reading-path closure → install manifest.
- **Bundler/installer:** materialize files into a target runtime dir.

---

## 10. Business Model (surfaces to design)

> "AdWords, for agent capabilities." Core registry free, open, MIT — forever. Monetize the highest-intent surface in AI: *the moment an agent asks how to do something.*

1. **Sponsored resolution (core revenue).** When an agent asks "send ETH" / "deploy a DB", vendors pay to be the **top, verified answer**. Developers get a better result than a blog post; vendors get **direct execution, not just a click**. Paid by infra & dev-tool companies.
   - *Product implication:* search results need a **verified/sponsored slot** model with provenance + a verified-node program (Q4 '26), kept distinct from organic semantic ranking.
2. **Enterprise (private registries & hosting).** Teams put internal skills, APIs, and runbooks on the **same graph substrate** so their agents learn from them like the public tree. Self-hosted or managed. Paid by AI-forward enterprises. Requires SSO, RBAC, audit (2027).

---

## 11. Why Now (market thesis)

Three converging curves:
1. **Deployment** — agents shipping in production everywhere (coding, commerce, on-chain).
2. **Architecture** — context windows are huge but training cycles are slow → **capability must live outside the weights**.
3. **Standards** — the industry got religion on skill formats (MCP, Claude Skills, OpenAI tools, Agent Skills directory). "The shape is right. The registry is missing."

> "Whoever owns the default knowledge layer for agents owns the default path from intent to execution."

---

## 12. Competitive Positioning

| | Cross-framework | Knowledge layer | Graph-native | Agent-first discovery | Executable |
|---|:--:|:--:|:--:|:--:|:--:|
| npm | ● | ○ | ○ | ○ | ● |
| Hugging Face | ● | partial | ○ | ○ | models only |
| MCP Registry | partial | ○ | ○ | servers only | ● |
| LangChain Hub | ○ | ○ | ○ | ○ | ● |
| Claude Skills | ○ | format | ○ | ○ | ● |
| **/dojo** | ● | ● | ● | ● | ● |

`●` full · `○` absent · `partial` subset. Dojo's wedge is being the **only** offering that is cross-framework **and** graph-native **and** carries a knowledge layer **and** does agent-first discovery **and** is executable.

---

## 13. Roadmap

| Phase | Milestones |
|---|---|
| **NOW · Q2 '26** | Open foundation: Registry, SDK, CLI, Web UI **live**; MIT on GitHub; seed ecosystems seeded |
| **Q3 '26** | Contributor flow: auth, publish, **trust signals**; GitHub-based contribution; community skill growth |
| **Q4 '26** | **Sponsored resolution**; vendor pilots; **verified node program**; first revenue |
| **2027** | Enterprise & private graphs; self-hosted registries; **SSO, RBAC, audit**; skill marketplace |

**Goal — by end of 2027, Dojo is the default answer to "How does my agent learn X?"**

---

## 14. Acceptance Criteria (v1, "live today")

A build conforms to this spec when:
- [ ] A node is fully defined by a single `node.md`, validating against the public schema.
- [ ] All five node types (ecosystem/standard/skill/context/sub) are representable and distinguishable.
- [ ] Body supports `[[URI]]`, `{{URI}}`, `#section`, and `→ route`; backlinks are auto-computed.
- [ ] `dojo search "<english>"` returns ranked `{uri,type,score}` with no caller-supplied schema/enum.
- [ ] `dojo learn <uri>` returns body + sections + reading path; `learn <uri>#<section>` returns the section.
- [ ] `dojo tree <uri>` returns the containment subtree.
- [ ] `dojo install <uri> <dir>` resolves deps + reading-path closure and materializes files into an arbitrary runtime dir.
- [ ] REST (`/v1/...`), CLI (`dojo ...`), and SDK expose parity for the search→learn→resolve→install loop.
- [ ] Same node installs and runs across ≥2 runtimes (e.g. Codex + Claude) — "same substrate."

---

## 15. Open Questions / Gaps (deck-silent — to confirm against implementation)

1. **`node.md` field names** — exact front-matter keys (esp. how `sub` declares its parent skill, embed resolution depth for `{{URI}}`).
2. **Search ranking** — embedding model, index tech, how sponsored vs organic results are merged + labeled.
3. **Script execution model** — sandboxing, runtime contract, language/interpreter assumptions, secrets/inputs to scripts.
4. **Versioning/resolution policy** — semver ranges in `deps`, conflict resolution, lockfiles.
5. **Trust & provenance** — node signing, the "verified node program," publisher identity (Q3–Q4 '26).
6. **SDK language(s)** and packaging format for `bundle`.
7. **Auth model** for publish + private/enterprise graphs (SSO/RBAC/audit target 2027).
8. **Registry storage** — git-backed vs database, and how GitHub fits the contributor flow.

---

*End of spec. Sourced entirely from the Dojo seed deck (16 slides). Sections marked "proposed"/"implied"/"gap" extrapolate the deck's stated primitives into a buildable surface and should be reconciled with the live `github.com/theslashdojo/dojo` implementation before build.*
