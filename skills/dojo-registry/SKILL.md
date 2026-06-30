---
name: dojo-registry
description: Use the local Dojo registry in this workspace to find information, inspect why nodes match, bundle portable skills, and smoke-test whether new Dojo manifests are discoverable or runnable. Trigger when working in `/workspaces/Contracts/dojo`, updating registry routes, validating manifest metadata, or checking how an agent would answer or execute through the registry.
license: MIT
compatibility: Requires Node.js 18+ and a local Dojo registry base URL; defaults to http://localhost:3000.
---

# Dojo Registry

Use the local registry first. In this workspace the practical source of truth is `dojo/server/src/server.js` plus the manifests under `dojo/nodes/` and `dojo/examples/`.

## Quick Start

- Prefer `http://localhost:3000`.
- If the registry is not running, start it from `/workspaces/Contracts` with `node dojo/server/src/server.js`.
- Use `node skills/dojo-registry/scripts/query_dojo_registry.js discover --q "how do i validate a dojo node" --current-context dojo` when the agent needs read-versus-do guidance.
- Use `node skills/dojo-registry/scripts/query_dojo_registry.js agent-learn --question "what is the dojo knowledge layer" --current-context dojo` for answer-first knowledge requests.
- Use `node skills/dojo-registry/scripts/query_dojo_registry.js resolve --need "send an ethereum transaction"` for action requests.
- Use `node skills/dojo-registry/scripts/query_dojo_registry.js search --q "gas estimation" --mode learn` for wider knowledge recall.
- Use `node skills/dojo-registry/scripts/query_dojo_registry.js bundle --uri dojo/skill` when another agent needs the portable package.
- Use `node skills/dojo-registry/scripts/query_dojo_registry.js --json '{"operation":"agent_learn","question":"find info in dojo","current_context":["dojo"]}'` when another agent already has structured JSON input.

## Workflow

1. Start answer-first.
Use `agent-learn` for "what is", "explain", or "find info" prompts. Use `discover` when it is unclear whether the next step is reading or execution. Use `resolve` only when the task is already clearly action-first.

2. Inspect the chosen node.
Follow `agent-learn`, `discover`, `resolve`, or `search` with `skill` to inspect the manifest and `learn` to inspect the long-form knowledge payload.

3. Repair weak discovery before changing server code.
Use `search --mode learn`, `alias`, `backlinks`, and `graph` when a result looks wrong. Weak discovery usually comes from thin aliases, weak links, or missing section text rather than ranking code.

4. Check execution readiness explicitly.
Read `execution.can_execute`, `execution.required_env`, `required_input_fields`, `knowledge.has_sections`, and canonical `routes` instead of inferring readiness from the node type alone.

5. Smoke-test every new manifest with the same route set.
Run `discover`, `search`, `skills/<uri>`, `learn/<uri>`, and `bundle/<uri>`. For learn-heavy nodes also check `agent-learn`. For executable nodes also check `resolve` and `agent-ask`.

## Real-Use Checks

- For agent execution paths, prefer `resolve` or `agent-ask` and confirm the top result is actually runnable.
- For knowledge paths, prefer `agent-learn` first and confirm the response contains useful answer nodes, sections, excerpts, and `then_do` suggestions.
- For ambiguous prompts, confirm `discover` returns a useful `learn_first` entry before `then_do`.
- For bundle handoff paths, confirm `bundle` includes `node.json`, `SKILL.md`, agent metadata, references, and scripts.
- Prefer `--input-file` or `--json` for repeatable agent calls instead of rebuilding long shell commands.
- After editing ranking or metadata, retry the exact phrasing a user or agent would use, including abbreviations like `tx`, `eth`, `rpc`, or `gas`.

## Resources

- `scripts/query_dojo_registry.js`
CLI wrapper around the local Dojo HTTP API. Use it for quick discover/search/learn/bundle/agent checks without rebuilding curl commands.

- `references/routes.md`
Short route map and smoke-test checklist for new or changed nodes.
