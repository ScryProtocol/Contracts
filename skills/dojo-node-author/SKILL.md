---
name: dojo-node-author
description: Create and update Dojo nodes for the AI agent knowledge registry based on tools, APIs, and dev guides.
---

# Dojo Node Author

This skill creates deep, modular Dojo nodes that conform to the Dojo spec and the Agent Skills spec. It helps you take raw API docs, tool instructions, or GitHub repositories and structure them into Dojo's `ecosystem` -> `context` -> `skill` hierarchy.

## Overview

Dojo defines a universal format for AI agent skills and knowledge: discoverable, composable, hierarchical units of capability. Any agent, any framework, any LLM can query the registry and get back executable skills and knowledge with full context.

Your job as an authoring agent is to break down dev guides and APIs into the 5 core Dojo objects (`ecosystem`, `standard`, `skill`, `context`, `sub`), generate their `node.json`/skills metadata, and populate deep wiki-like content.

## Guide & How to Use

When asked to create a Dojo node out of a tool (e.g., GitHub API, a new CLI tool, a smart contract framework):

1. **Information Extraction**:
   - Search for the tool's documentation for core concepts and capabilities.
   - Identify the execution footprint (what agents can run) versus the context domain (what agents should *know*).

2. **Dojo Hierarchy Framing**:
   - `ecosystem`: The root namespace (e.g., `github`, `ethereum`).
   - `skill`: Actionable primitives (e.g., `pull-request`, `deploy-contract`).
   - `context`: Deep-dive reference nodes (e.g., `api-limits`, `gas-optimizations`).

3. **Writing the Manifest (`node.json`)**:
   - Follow the `dojo/spec.md`. Ensure `type`, `uri`, `context`, `info`, and `body` are all rich and complete.
   - Use wiki-links (e.g., `[[github/pull-request#create]]`) to weave the `context` nodes together like Obsidian notes.

4. **Generating the Agent Skill Format:**
   - Skills inside Dojo should be fully portable to the [Agent Skills specification](https://github.com/agentskills/agentskills/blob/main/docs/specification.mdx).
   - Beside the `node.json`, generate a `SKILL.md` (metadata frontmatter and markdown body), `scripts/` dir, and `references/` dir for the runnable capabilities for skills.

## Context

Agents learn from Context nodes. As you build ecosystems out of tools, you must populate `body`, `sections`, and `aliases`. These are the "Obsidian notes of the agent world." Split concepts across `info`, `backlinks`, and `related` array fields in the `node.json`, ensuring the agent knowledge graph remains navigable.


## Node Manifest (`node.json`)

Every node is defined by a `node.json` file. This is the atomic unit of the ecosystem.

### 2.1 Full Schema

```jsonc
{{
  "name": "dojo",
  "version": "1.0.0",
  "uri": "dojo",
  "type": "ecosystem",
  "context": "Dojo - the universal knowledge layer for AI agents",
  "info": "Dojo defines a universal format for AI agent skills and knowledge: discoverable, composable, hierarchical units of capability. Any agent, any framework, any LLM can query the registry and get back executable skills and knowledge with full context. This root explains what Dojo is, how to navigate the canonical `nodes/dojo` tree, where the spec lives and how the packaged [[dojo/skill]] turns the registry into a portable skill bundle for other agents.",
  "parent": null,
  "tags": [
    "dojo",
    "ecosystem",
    "overview",
    "format",
    "registry",
    "skills",
    "knowledge",
    "manifests",
    "api",
    "validation",
    "publishing"
  ],
  "aliases": [
    "dojo",
    "dojo overview",
    "what is dojo",
    "how to use dojo",
    "dojo spec overview",
    "dojo node tree",
    "dojo manifest format",
    "dojo knowledge graph",
    "dojo manifest core"
  ],
  "triggers": [
    "what is dojo",
    "whats dojo",
    "how do i use dojo",
    "show dojo overview",
    "explain the dojo ecosystem",
    "where do i start in dojo",
    "where is the dojo spec",
    "why start with manifest core",
    "why does dojo link to manifest core"
  ],
  "body": "# Dojo Overview\n\nDojo defines a universal format for AI agent skills and knowledge, discoverable, composable, hierarchical units of capability. Any agent, any framework, any LLM can query the registry and get back executable skills and knowledge with full context.\n\nThe knowledge layer is what makes Dojo more than npm. Every node in the tree eco, standard, skill, context, sub can carry rich, linked, wiki-like content. They are the Obsidian notes of the agent world. Context nodes are how agents learn.\n\nDojo is a knowledge graph with executable skills. The spec starts from hierarchical capability units, but the important extension is the knowledge layer: nodes can carry `context`, `info`, `body`, `sections`, `aliases`, `links`, `related`, and scripts. That lets an agent discover, learn, and execute from the same graph instead of jumping between disconnected docs and tools.\n\nAt the base level, Dojo defines the manifest in `node.json`. At runtime, it becomes a searchable graph spanning five node types: `ecosystem`, `standard`, `skill`, `context`, and `sub`. The spec explicitly treats `context` nodes as first-class citizens, which is why Dojo is better understood as a knowledge-native registry than as a package catalog with docs bolted on.\n\n## Design\n\n1. **Hierarchical** — Nodes form trees, ecosystem → standard → skill → sub-skill\n2. **Self-describing** — Every node carries its own context, docs, and schema\n3. **Composable** — Skills reference and depend on other skills\n4. **Agent-native** — Designed for LLM agents to discover and execute, not just humans\n5. **Wiki-like** — Rich info fields, linked references, living documentation\n6. **Executable** — Scripts are first-class: agents run them, not just read them\n\nFive node types. The nesting is **flexible** — any type can appear at any depth, with a few constraints.\n\n```\necosystem (root)\n│   Broad domain. No parent. The top of the tree.\n│   Examples: openai, github, docker, aws, postgres\n│\n├── standard\n│   A protocol, spec, or convention. Can live under an eco,\n│   a skill, or even another standard.\n│   Examples: rest, graphql, oauth2, openapi\n│\n├── skill\n│   A concrete, executable capability with scripts.\n│   Can live under an eco, a standard, or another skill.\n│   Examples: query, deploy, send, build\n│\n├── context\n│   An info-only node. Wiki-like documentation with no scripts.\n│   Used for reference material, guides, specs, or grouping.\n│   Can live anywhere in the tree.\n│   Examples: indexing-guide, caching-strategies, troubleshooting\n│\n└── sub\n    A specialized variant of a skill.\n    Must have a skill parent.\n    Examples: deploy-preview, query-explain, build-multi-stage\n```\n\n```\nopenai                                eco\n├── chat                              skill\n│   ├── complete                      sub\n│   └── stream                        sub\n├── embeddings                        skill\n├── assistants                        skill\n│   └── threads                       skill (skill under skill)\n│       ├── create                    sub\n│       └── run                       sub\n├── models                            context (info about available models)\n└── rate-limits                       context (guide to rate limit handling)\n```\n\n## Why dojo\n\nDojo is the Google, NPM, and wiki for AI capabilities. It is a knowledge layer and simple source for any knowledge and skills an agent might need. It is designed to be the canonical source of truth for agent-facing capabilities, with a standard format that any framework can implement and any agent can query.\n\nAgents need a source for not just what but how. As agents proliferate, they need a way to discover what they can do and how to do it. Dojo provides a universal layer for skills and knowledge: discoverable, composable, hierarchical units of capability.\n\n",
  "sections": [],
  "links": [
    { "uri": "dojo/spec#manifest-core", "context": "Start here for the minimum manifest contract every node shares" },
    { "uri": "dojo/knowledge#learn-and-graph-endpoints", "context": "How agents consume the knowledge graph" },
    { "uri": "dojo/contributing#quickstart", "context": "Authoring entry point" },
    { "uri": "dojo/architecture#source-of-truth", "context": "Why `nodes/` is the runtime source of truth" },
    { "uri": "dojo/api#discovery-routes", "context": "Discovery endpoints for tree and skill lookup" },
    { "uri": "dojo/api#knowledge-routes", "context": "Knowledge endpoints for learn, graph, alias, and backlinks" },
    { "uri": "dojo/api#agent-routes", "context": "Agent ask and learn routes for do-path and learn-path workflows" }
  ],
  "related": [
    { "uri": "dojo/spec", "relation": "prerequisite", "note": "The spec is the source of truth for the structure modeled by this tree" },
    { "uri": "dojo/knowledge", "relation": "see-also", "note": "The knowledge guide explains why the tree carries richer graph fields" },
    { "uri": "dojo/api", "relation": "implements", "note": "The API is the operational surface of the model introduced here" },
    { "uri": "dojo/skill", "relation": "see-also", "note": "The packaged dojo skill makes the registry portable across agent runtimes" }
  ],
  "more": {
    "docs": "https://github.com/dojo-registry/dojo/blob/master/nodes/dojo/README.md",
    "spec": "https://github.com/dojo-registry/dojo/blob/master/SPEC.md"  },
  "frontmatter": {
    "created": "2026-04-05",
    "updated": "2026-04-10",
    "author": "dojo-community",
    "audience": "contributors, integrators, and agent authors",
    "estimated_reading_time": "7 min",
    "prerequisites": [],
    "status": "living",
    "confidence": "high"
  },
  "author": "dojo-community",
  "license": "MIT",
  "repository": "https://github.com/dojo-registry/dojo",
  "created": "2026-04-05T00:00:00Z",
  "updated": "2026-04-10T00:00:00Z",
  "status": "published"
}
```
## 3. Type Hierarchy

Five node types. The nesting is **flexible** — any type can appear at any depth, with a few constraints.

```
ecosystem (root)
│   Broad domain. No parent. The top of the tree.
│   Examples: openai, github, docker, aws, postgres
│
├── standard
│   A protocol, spec, or convention. Can live under an eco,
│   a skill, or even another standard.
│   Examples: rest, graphql, oauth2, openapi
│
├── skill
│   A concrete, executable capability with scripts.
│   Can live under an eco, a standard, or another skill.
│   Examples: query, deploy, send, build
│
├── context
│   An info-only node. Wiki-like documentation with no scripts.
│   Used for reference material, guides, specs, or grouping.
│   Can live anywhere in the tree.
│   Examples: indexing-guide, caching-strategies, troubleshooting
│
└── sub
    A specialized variant of a skill.
    Must have a skill parent.
    Examples: deploy-preview, query-explain, build-multi-stage
```

### 3.1 Rules

1. An `ecosystem` has no parent — it is always the root
2. A `standard` can have any parent type except `sub`
3. A `skill` can have any parent type except `sub`
4. A `context` can have any parent type — it is the most flexible node
5. A `sub` must have a `skill` parent — it is always a leaf variant
6. Only `skill` and `sub` nodes may have `scripts` — standards and contexts never execute
7. Inline `skills` array can nest to any depth
8. Any node can have `depends` references to any other node

### 3.3 Nesting Examples

**OpenAI** — standards and skills under the eco, with context nodes for guides:

```
openai                                eco
├── chat                              skill
│   ├── complete                      sub
│   └── stream                        sub
├── embeddings                        skill
├── assistants                        skill
│   └── threads                       skill (skill under skill)
│       ├── create                    sub
│       └── run                       sub
├── models                            context (info about available models)
└── rate-limits                       context (guide to rate limit handling)
```

**Docker** — skills directly under eco, standards nested under skills:

```
docker                                eco
├── images                            skill
│   ├── build                         sub
│   ├── push                          sub
│   └── multi-stage                   sub
├── containers                        skill
│   ├── run                           sub
│   ├── exec                          sub
│   └── logs                          sub
├── compose                           skill
│   └── profiles                      standard (nested under a skill!)
│       └── activate                  skill
├── best-practices                    context (Dockerfile tips, no scripts)
└── networking                        context (bridge, host, overlay modes)
```

**GitHub** — skills directly under eco, context node grouping auth:

```
github                                eco
├── repos                             skill
│   ├── create                        sub
│   ├── clone                         sub
│   └── settings                      sub
├── issues                            skill
├── pulls                             skill
├── actions                           skill
│   └── workflows                     skill (skill under skill)
│       ├── deploy                    sub
│       └── test                      sub
└── auth                              context (info about GitHub auth)
    └── oauth2                        standard
        └── authorize                 skill
```

**Key insight**: `docker/compose/profiles` is a standard that lives under a skill. This is valid — standards describe *what protocol* a skill or its children follow, regardless of where they sit in the tree. Similarly, `github/auth` is a context node that groups auth-related info and children, even though it has no scripts itself.

### 3.5 The `context` Type

Context nodes are first-class citizens — not secondary to skills. Dojo is a **knowledge graph with executable skills**, not a skill registry with docs attached. Context nodes are how agents learn.

---

## 4. Knowledge Layer

The knowledge layer is what makes Dojo more than npm. Every node in the tree — eco, standard, skill, context, sub — can carry rich, linked, wiki-like content. But `context` nodes exist *purely* for knowledge. They are the Obsidian notes of the agent world.

### 4.1 The `body` Field

Every node can carry a `body` — long-form markdown content that goes far beyond the one-line `context` and paragraph-length `info`:

The `body` supports:
- Full markdown (headings, code blocks, tables, lists)
- Wiki-links via `[[uri]]` syntax — links to other nodes in the graph
- Inline references via `{{uri}}` — embeds the `context` one-liner of another node
- Code examples with language tags
- Math notation (LaTeX)


## Validation Checklist

Before finishing node creation:
- [ ] Is there an `ecosystem` root node?
- [ ] Are `skill` thoroughly documented?
- [ ] Are APIs documented?
- [ ] Are `context` nodes deeply linked with `[[...]]` syntax?
- [ ] Do `skill` nodes contain a compliant `SKILL.md` with `name` and `description` frontmatter?
- [ ] Are all scripts isolated to `scripts/` with proper references in `node.json` and `SKILL.md`?
