# Dojo Route Map

Use these routes in this order when validating a new or changed node:

1. `GET /v1/discover`
Use when a natural-language prompt may need reading before execution. Check that `learn_first` and `then_do` both make sense.

2. `POST /v1/agent/learn`
Use for prompts like "what is", "explain", or "find info". Check for useful answer nodes, excerpts, sections, and `then_do` suggestions.

3. `GET /v1/search`
Use for broader discovery and for learn-oriented phrasing with `mode=learn`.

4. `GET /v1/skills/<uri>`
Check `execution` and `knowledge` summaries plus ancestry and children.

5. `GET /v1/learn/<uri>`
Check `body`, `sections`, `reading_path`, `focused_section`, and `relevant_sections` when using `question=...`.

6. `GET /v1/bundle/<uri>`
Check that the export includes `node.json`, `SKILL.md`, agent metadata, references, scripts, and tests when present.

7. `GET /v1/resolve` and `POST /v1/agent/ask`
Use for executable intent phrasing such as "send an ethereum transaction" or "deploy a contract". Check that an agent gets a runnable recommendation with missing env and required input fields.

# Smoke Test Checklist

- Query the exact user phrasing, not just the URI.
- Retry with abbreviations such as `tx`, `eth`, and `rpc`.
- Confirm `discover` returns a usable `learn_first` entry before `then_do`.
- Confirm `resolve` and `agent/ask` return the executable child, not only a parent or ecosystem.
- Confirm `search --mode learn` and `agent/learn` surface the context node or section you expect.
- Confirm `bundle` exposes the package files another agent would need to reuse the node.
- If ranking is wrong, inspect aliases, triggers, section tags, and graph links before editing the server.
