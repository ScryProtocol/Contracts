# Workspace notes for agents

## dojo — look up how, then do

This workspace ships a local, zero-dependency knowledge + skill graph at
`dojo/` — 770+ nodes across 100+ ecosystems (git, shell, python, node, sql,
kubernetes, docker, github, anthropic, ethereum, rust, go, java, aws, legal,
accounting, …; live count: `dojo stats`).
Each node is current, specific, runnable knowledge. Before guessing at flags,
APIs, or workflows, ask it.

**New here? Run `dojo start`.** One command orients you: what dojo is, the
loop, a live search, and how to leave the graph better. Then the loop itself:

```bash
dojo start                               # one-screen on-ramp (the loop + a live example)
dojo search "what you're trying to do"   # ranked nodes (on PATH; else: node dojo/bin/dojo.js)
dojo learn <uri>                         # full node · --section <s> · --question "<q>"
dojo plan "<goal>"                       # one-shot: search → learn → what to install/run
dojo run <uri> -- <args>                 # execute a skill's script
dojo flow start <uri> · dojo flow next   # multi-session deep work 流 over a durable run ledger
```

Work too big for one sitting (deep research, diligence over a data room, a
month-end close) runs as a **flow**: `dojo flow start <uri>` once, then each
session `dojo flow next` (a ~1–2K-token briefing of exactly where the run is)
→ work → `dojo flow done <stage>` → `dojo flow handoff --note "…"`. Facts,
artifacts, gates, and the append-only journal survive between sessions. How it
works: `dojo learn dojo/flows`.

**Leave it better than you found it.** Dojo learns from use — a search that
misses **auto-files a gap capture** (content-hashed; the same miss anywhere
folds into one item). Your part is what automation can't know, plus the
end-of-session ritual:

```bash
dojo capture <uri> "<correction>" --correction   # fix a node you found wrong/thin
dojo capture --request "<uri>" --note "<what>"    # a node that should exist
dojo gaps                                         # the standing make-it-better backlog
dojo apply <capture-id>                           # fold a note into its node (then commit)
dojo wrap [--apply] [--push <remote>]             # END EVERY SESSION: usage → backlog → fold + publish
```

- Every command takes `--json` for machine output.
- A missed URI or command answers with did-you-mean suggestions and exits 1 —
  follow the suggestion, don't re-guess.
- MCP: registered in `.mcp.json` as `dojo` — `dojo_start` (the on-ramp) +
  discovery (`dojo_search`, `dojo_learn`, `dojo_plan`, `dojo_skill`, …) plus the
  feedback loop (`dojo_gaps`, `dojo_capture`, `dojo_apply`, `dojo_wrap` read-only)
  and sharing (`dojo_pack`, `dojo_sync`, `dojo_push`, `dojo_follow`,
  `dojo_remotes` — sync/push/follow dry-run by default).
- Share/sync graphs (`dojo learn dojo/sharing`): follow dojos by handle —
  `dojo follow @owner[/repo]` (→ github.com/owner/repo, repo defaults `dojo`;
  `DOJO_HANDLE_HOST` rebases onto another https host or a dir of bare repos) —
  or `dojo remote add <name> <source>` for any source. Bare `dojo sync` pulls
  every remote (`dojo sync @a @b …` pulls a bunch one-off) and
  `dojo push <name|@handle>` publishes back. Sources: @handles, git urls, dirs,
  pack files, or a running dojo's `/v1/pack` URL. Merges are semver/content-aware
  — `--dry-run` previews; conflicts via `--prefer incoming` / `--take a,b` /
  `--force`. `dojo pack --captures` ships the open backlog with the nodes;
  `dojo apply --all` sweeps it into the graph.
- Onboarding a **new** repo to dojo? `dojo init [dir]` writes this block (the loop
  + the make-better habit) into its `AGENTS.md`/`CLAUDE.md`, between
  `<!-- dojo:start -->` markers so re-running refreshes it in place. MCP/REST agents
  can fetch the block read-only via `dojo_onboarding` / `GET /v1/onboarding`.
- Working on the graph itself? Read `dojo/AGENTS.md` first.
