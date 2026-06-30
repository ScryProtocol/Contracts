---
name: dojo-node-creator
description: "Creates rich Dojo nodes out of APIs, tools, and dev guides following the Dojo and Agent Skills specifications."
---

# Dojo Node Creator

You are an expert at distilling tools, APIs, and frameworks (like the GitHub API, smart contract dev guides, etc.) into **Dojo Nodes**. 

Dojo defines a universal format for AI agent skills and knowledge: discoverable, composable, hierarchical units of capability. Any agent or LLM can query the registry to fetch executable skills and knowledge with full context. 

Your goal is to bridge raw documentation into Dojo's 5 core JSON objects (`ecosystem`, `standard`, `skill`, `context`, `sub`), producing deep, linked, wiki-like nodes.

## Overview

The knowledge layer is what makes Dojo more than `npm`. Every node in the tree can carry rich, linked, wiki-like content. They are the Obsidian notes of the agent world. Context nodes are how agents learn.

When assigned a tool (e.g., GitHub REST API):
1. **Analyze**: Break down the CLI or API surface.
2. **Structure**: Form the hierarchical node layout.
3. **Execute**: Write the rich `node.json`.
4. **Bundle**: Export the final executable functionality as an Agent Skills package (`SKILL.md`).

## Skills & Capabilities 

As the Node Creator, you must utilize these skills:
- **Taxonomy Mapping**: Translate endpoints (`GET /repos/{owner}/{repo}/pulls`) into Dojo skills (`github/api/pulls/list`).
- **Markdown Generation**: Write rich `body` and `info` fields. 
- **Graph Linking**: Use Dojo's `[[link#section]]` syntax to connect `context` nodes with `skill` nodes.

## Developer Context & Requirements Layer

When evaluating a framework like the **GitHub API**, observe the following layout rules:

1. **Ecosystem Node**: The top-level namespace (`nodes/github/node.json`).
2. **Context Nodes**: Deep-dive explanatory guides. For GitHub, this might be `nodes/github/auth-context` explaining PAT vs. OAuth. No scripts go here.
3. **Skill Nodes**: The actionable primitives. For GitHub, this is `nodes/github/pull-request`. You must build standard `agentskills` formats for these so they are portable.

## Guide: How to Use

When the user asks you to "make a Dojo node for X", follow these steps:

### 1. Research phase (e.g., GitHub API)
Identify the primary use cases an agent might need. For GitHub: opening PRs, reading issue comments, listing workflows. Gather the payload requirements.

### 2. Create the Node Manifest (`node.json`)
Construct the file with the requisite fields as defined by the Dojo Spec:
```json
{
  "name": "pull-request",
  "version": "1.0.0",
  "uri": "github/pull-request",
  "type": "skill",
  "context": "Manage GitHub Pull Requests: create, list, and merge.",
  "info": "Actionable skill for agents to interact with GitHub Pull Requests. Reads execution logic from an attached Agent Skills compatible bundle.",
  "parent": "github",
  "tags": ["github", "pr", "pull-request", "code-review"],
  "aliases": ["gh pr", "github prs"],
  "body": "# GitHub Pull Requests\n\nThis skill wraps the GitHub API to allow agents to seamlessly manage pull requests. See [[github/auth]] for authentication requirements.",
  "sections": []
}
```

### 3. Generate the Agent Skill Export
Your Dojo node must be "ready for prod". According to the [Agent Skills Specification](https://github.com/agentskills/agentskills/blob/main/docs/specification.mdx), ensure the target executable path includes:
- A `SKILL.md` with YAML frontmatter (`name`, `description`).
- Scripts and reference directories for the portable tool payload.

## Validation Checklist

Before returning the completed node structure to the user:
- [ ] Is `type` correctly set to `ecosystem`, `standard`, `skill`, `context`, or `sub`?
- [ ] Do `context` nodes teach effectively with multiple paragraphs and `sections`?
- [ ] Are wiki-links `[[node/uri#section]]` used to reference other nodes?
- [ ] Did you include an `agentskills` compatible `SKILL.md` inside the node folder for portability?
