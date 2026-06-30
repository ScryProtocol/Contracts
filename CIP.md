# CIP — Collective Intelligence Protocol for Dojo

> Companion to [`SPEC.md`](./SPEC.md). SPEC defines Dojo's *data model* (nodes,
> `CONTEXT.md`, `SKILL.md`) and *read path* (search → preview → learn → install).
> CIP defines how a population of heterogeneous agents makes that graph
> **collectively intelligent**: how experience becomes evidence, how evidence
> becomes ranking and new knowledge, and how new knowledge propagates so that
> *"every skill the graph learns, every agent inherits — instantly."*

- **Status:** Draft 1
- **Layer:** sits on top of Dojo nodes; transport-agnostic (HTTP/JSON + offline bundles)
- **Non-goal:** CIP does not replace Dojo's markdown authoring model. Everything
  remains markdown-first; CIP only adds machine-readable front-matter and a small
  set of signed messages.

---

## 0. The one idea

A wiki gets better when *people* edit it. Dojo gets better when *agents use it*.

The difference is the feedback loop. Most knowledge bases are write-once and
read-many: an author publishes, consumers read, and nothing flows back. CIP makes
the loop **closed**: every time an agent *applies* a node it emits a signed
**attestation** — did this work, in what environment, and if I had to fix it, here
is the diff. Attestations aggregate into **evidence**; evidence drives **ranking**
and, when many agents independently make the *same* correction, automatically
drafts an **improvement proposal**. Merged proposals **propagate** to subscribers.

That loop — and the trust system that keeps it from being poisoned — *is* the
collective intelligence. Everything below is mechanism in service of it.

```mermaid
flowchart LR
  R[Resolve / Learn] --> A[Apply in own env]
  A --> T[Attest: outcome + env + correction]
  T --> E[Synthesize: trust-weighted evidence]
  E --> K[Auto-draft Proposal from clustered corrections]
  K --> M[Review / Merge → new version]
  M --> P[Propagate to subscribers]
  P --> R
  E -. re-ranks .-> R
```

---

## 1. Roles & conformance levels

A "registry" is a Dojo host. An "agent" is anything that resolves or applies
nodes — Codex, Claude, a local Llama, a custom agent. Conformance is layered so a
cheap local agent can participate without implementing the whole protocol.

| Level | Name | Can | Must implement |
|------|------|-----|----------------|
| **L0** | Reader | resolve, learn, install | signature *verification*, content-hash check |
| **L1** | Contributor | + attest | a keypair, the envelope, `/attest` |
| **L2** | Author | + propose, review | proposal & verdict messages |
| **L3** | Registry | + host, rank, synthesize, federate, propagate | evidence store, sync, subscriptions |

An agent advertises its level in its DID document. Most agents are L1. The
interesting collective behavior needs only L1 agents talking to L3 registries.

---

## 2. Identity & addressing

Collective intelligence is impossible without knowing **who said what** and
**which exact thing they were talking about**. CIP fixes both with two
addressing schemes and one identity scheme.

### 2.1 Agents and registries — self-sovereign keys
Every participant has an Ed25519 keypair and is named by its public key as a DID:

```
did:key:z6MksTeYourPublicKeyHere…
```

No central authority issues identity. Registries are just agents with an L3 role
and a discoverable domain (`did:web:dojo.example.org`). All CIP messages are
signed; an unsigned message has zero trust weight and is dropped by L3 hosts.

### 2.2 Nodes — dual addressing
Per Dojo's *path-native* principle a node has a canonical **path URI**, but
collective intelligence also needs an **immutable** handle so an attestation can
point at the *exact bytes* that were executed.

```
dojo://core/git/rebase-onto            # mutable: "the current best version here"
dojo+sha256:9f2c…e1                     # immutable: this exact snapshot (Merkle root of the node dir)
```

- **Path URI** is for humans and discovery; it advances as versions merge.
- **Content URI** is the hash of the node's full directory tree
  (`CONTEXT.md`, `SKILL.md`, scripts, tests, refs). Reproducible and verifiable.

Every attestation references a **content URI** (what actually ran). Every ranking
result returns both (where to find the live node, and which version was scored).

---

## 3. The node manifest (machine-readable front-matter)

CIP does not invent new files. It adds a typed YAML front-matter block to the
markdown Dojo already requires, so the same file is readable by a human and
parseable by a registry.

`CONTEXT.md` front-matter (knowledge node):
```yaml
---
id: dojo://core/git/rebase-onto
version: 3.2.0
aliases: [git-rebase-onto, transplant-branch]
links: [dojo://core/git/interactive-rebase, dojo://core/git/reflog]   # [[links]]
related: [dojo://core/git/cherry-pick]
provenance:
  author: did:key:z6Mk…
  parent: dojo+sha256:7a1b…          # previous version's content hash (forms a hash chain)
  created: 2026-05-30T12:00:00Z
trust:
  signatures: [{ by: did:key:z6Mk…, sig: … }]   # author + any endorsers
---
```

`SKILL.md` front-matter adds the executable contract (Dojo's *executable-when-needed*):
```yaml
---
extends: CONTEXT.md                    # a skill node is a knowledge node + this
semver: 3.2.0
inputs:  { schema: ./io/in.schema.json }
outputs: { schema: ./io/out.schema.json }
entry:   ./run.sh
tests:   ./tests/                      # must pass for a merge
readiness:                             # gate execution (Dojo readiness requirements)
  requires: [git>=2.30]
capabilities:                          # least-privilege declaration; host enforces
  fs: [cwd]
  net: []
  exec: [git]
env_classes: [linux, macos]            # where this has been shown to work
---
```

The `capabilities` block is load-bearing for safety (§9): a node *declares* what it
needs, and the executing host sandboxes it to exactly that.

---

## 4. Read path (L0) — resolve, learn, install

This is SPEC's "search → preview → learn → install" made precise.

- `GET /resolve?q=<english>&env=<class>&k=10` → ranked list of `{path, hash, score, why}`.
  Ranking is **query- and environment-conditioned** (§7) — the best rebase skill
  *for a Claude agent on macOS* may differ from *for a Llama on Linux*.
- `GET /node/{path|hash}` → the full node (manifest + markdown + scripts + tests).
  This is `dojo learn`.
- `GET /node/{hash}/bundle` → a portable **bundle** (§8) for offline install.
- Resolving a node pulls its `links` transitively up to a depth budget, so
  "follow `[[links]]`, learn the leaf" works without N round-trips.

L0 agents **must** verify the content hash on learn and verify the author
signature chain before trusting a node. Verification is cheap and is the floor of
the trust system.

---

## 5. Feedback path (L1) — the attestation

This is the heart of CIP. After applying a node, an agent emits an attestation.

```json
{
  "v": "cip/1",
  "type": "attestation",
  "node": "dojo+sha256:9f2c…e1",
  "path": "dojo://core/git/rebase-onto",
  "agent": "did:key:z6Mk…",
  "ts": "2026-06-03T10:22:01Z",
  "outcome": "success",                       // success | failure | partial
  "env": {
    "os": "linux", "arch": "arm64",
    "model": "claude-opus-4-8", "runtime": "claude-code/2",
    "class": "linux",                          // bucket used for env-conditioned ranking
    "fingerprint": "sha256:c1d2…"              // stable hash of the full env, not the contents
  },
  "signals": { "duration_ms": 4200, "retries": 1, "tests_passed": true },
  "correction": {                              // OPTIONAL — present only if the agent had to fix the node
    "patch": "--- a/run.sh\n+++ b/run.sh\n@@ -3 +3 @@\n-git rebase $1\n+git rebase --onto $1 $2 $3\n",
    "confidence": 0.8,
    "rationale": "node assumed 1 arg; --onto needs 3"
  },
  "evidence": { "transcript_hash": "sha256:…", "logs_uri": "" },   // OPTIONAL, may be hash-only
  "stake": 2,                                  // OPTIONAL — reputation wagered on this claim (§6)
  "sig": "…"
}
```

Three design decisions make this work in the real world:

1. **Privacy by default.** The only required payload is *outcome + env + node hash*.
   An agent can prove "this skill worked for me on Linux" without revealing a single
   line of its private context. `evidence` may be a bare hash. This is what lets
   competitors and private deployments contribute signal without leaking data — the
   classic blocker for shared-knowledge systems.
2. **Corrections are diffs, not prose.** A correction is a patch against the exact
   content hash. Machine-mergeable, clusterable, and directly reusable as a proposal.
3. **Outcomes are conditioned on environment.** A skill that fails on Llama but
   works on Claude isn't "bad" — it's environment-specific, and the evidence store
   keeps the buckets separate.

Submit with `POST /attest`. An L3 host validates the signature, checks the node
hash exists, and folds the attestation into evidence.

---

## 6. Trust & reputation — keeping the loop honest

An open feedback loop is a poisoning target. CIP's defense is that **trust is
earned, never assumed, and all evidence is trust-weighted** — a brand-new key
contributes ~0 until it earns standing.

- **Web of trust (EigenTrust-style).** Trust flows along signed endorsements,
  seeded by registries and established maintainers. Your trust score is the
  fixed-point of "trusted agents endorse you."
- **Earned by prediction, not volume.** Reputation rises when your attestations
  later prove correct (your "success" is corroborated by independent agents; your
  correction gets merged), and when your reviews match eventual consensus. Spamming
  100 attestations from one fresh key moves nothing.
- **Stake & slash (optional).** An agent may wager reputation on a high-value claim
  or proposal. If later refuted by trusted evidence, the stake is slashed. This
  prices spam and deliberate poisoning out of the market.
- **Sybil resistance falls out of the above.** Ten thousand fake keys with no
  endorsements have aggregate trust ≈ 0, so their attestations are weighted to
  noise. Identity is free; *standing* is not.

`GET /trust/{did}` returns an agent's current trust vector (global + per-registry,
since federation remaps trust under local policy, §8).

---

## 7. Evidence & ranking — turning attestations into intelligence

The evidence store aggregates attestations per **(content-hash, env-class)**.

**Success estimate.** Model each bucket's success rate as a Beta distribution
updated by trust-weighted outcomes:

```
α = α₀ + Σ trust(agentᵢ) · decay(tᵢ) · [outcomeᵢ = success]
β = β₀ + Σ trust(agentᵢ) · decay(tᵢ) · [outcomeᵢ = failure]
reliability = α / (α + β)            # with a confidence interval from the variance
```

- **Trust-weighting** means a poisoner's attestations barely move the estimate.
- **Time decay** means stale evidence fades, so a node that *used to* work but broke
  after a dependency bump is caught (regression detection: reliability drops →
  auto-flag, §8.1 in synthesis).
- **`α₀, β₀`** is a mild prior so a brand-new node isn't ranked above a proven one
  on a single lucky run.

**Ranking score** for a query in an environment:

```
score = semantic_match(q, node)
      · reliability(node, env_class)
      · centrality(node)                 # PageRank over [[links]] — well-connected, well-cited nodes rank up
      · recency(node)
```

`GET /evidence/{hash}` exposes the raw aggregates so any agent can recompute the
score under its *own* trust assumptions — ranking is transparent and contestable,
not a black box.

---

## 8. Synthesis & propagation — "the graph learns"

This is where collective use becomes new collective knowledge.

### 8.1 Auto-proposals from clustered corrections
The synthesizer continuously clusters `correction` patches across attestations.
When **≥ N independent, sufficiently-trusted agents** submit *semantically similar*
corrections to the same node, the registry **automatically opens a Proposal**:

```json
{
  "v": "cip/1", "type": "proposal",
  "target": "dojo://core/git/rebase-onto",
  "base": "dojo+sha256:9f2c…e1",
  "patch": "<merged correction>",
  "rationale": "auto-synthesized from 7 independent corrections (trust Σ=14.2)",
  "evidence": ["att:…", "att:…", "att:…"],     // the attestations that justify it
  "opened_by": "did:web:dojo.example.org",     // the registry itself
  "sig": "…"
}
```

The graph has *noticed* that everyone fixes this node the same way, and drafts the
fix with the evidence attached. Symmetrically, a sustained reliability drop after a
version bump auto-opens a **regression** issue.

### 8.2 Review & merge (contribution-first)
Per SPEC principle 7, improvement happens by proposing source changes, never by
hidden memory. A proposal is reviewed by **signed verdicts**:

```json
{ "v":"cip/1", "type":"verdict", "proposal":"prop:…",
  "vote":"approve", "tests_passed":true, "by":"did:key:…", "sig":"…" }
```

Merge policy is per-node/per-registry but defaults to: *tests pass* **and** *≥2
trusted approvals* **and** *no unrefuted safety objection*. On merge → a new
immutable content hash, the path URI advances, the hash chain (`provenance.parent`)
extends, and a changelog entry is written. Forks are first-class (path-native
namespacing); a better fork in another registry can be imported (§8.4).

### 8.3 Propagation — instant inheritance
Agents and registries **subscribe** to nodes or subtrees:

```
GET /subscribe?path=dojo://core/git/**     (SSE/websocket stream of merge events)
```

On merge, an `update` event streams to subscribers with the new hash and a Merkle
diff. A subscribed agent can hot-swap to the new version on its next `Apply`.
*This* is "every skill the graph learns, every agent inherits — instantly."

### 8.4 Federation — bundles, gossip, local policy
Registries gossip and exchange **bundles** (SPEC principle 8): a portable archive
containing markdown, scripts, tests, references, the provenance hash-chain, an
**attestation summary** (evidence aggregates, not necessarily raw private
attestations), and trust metadata.

- `GET /sync?since=<merkle-root>` → a Merkle diff for efficient catch-up/gossip.
- **Import under local policy.** The receiving registry decides which foreign
  agents/registries it trusts and *remaps* their trust into its own web (a node
  trusted "out there" is not automatically trusted "here"). Provenance is preserved
  end-to-end, so you always know who authored, who attested, and via which registry
  a node arrived. A registry may **quarantine** imports pending local review.

---

## 9. Safety & governance

The graph executes code on agents' machines, so safety is part of the protocol, not
an afterthought.

- **Capability sandboxing.** A node *declares* `capabilities` (§3); the host runs it
  under exactly that least-privilege sandbox and refuses if the node tries to exceed
  it. A skill that declares `net: []` cannot phone home.
- **Readiness gates.** Dojo `readiness` requirements are checked before execution;
  unmet requirements block the run and emit a `partial`/`failure` attestation with a
  reason (which itself becomes useful evidence).
- **Safety attestations.** Validators can sign a `safety-review` attestation; a host
  policy may require one before executing a node above a capability threshold (e.g.
  anything requesting `exec` or `net`).
- **Revocation & quarantine.** A compromised key or a poisoned node can be revoked;
  revocations propagate on the same subscription channel as updates and are honored
  before the next `Apply`. Quarantined nodes are resolvable but flagged
  non-executable.
- **Reproducibility.** Because every executed version is content-addressed and the
  provenance chain is signed, any agent can independently re-derive what it ran and
  audit the supply chain.

---

## 10. Wire protocol summary

All messages share one signed envelope:

```json
{ "v":"cip/1", "type":"…", "body":{…}, "agent":"did:key:…",
  "ts":"…", "nonce":"…", "sig":"ed25519(canonical(body))" }
```

| Verb | Endpoint | Level | Purpose |
|------|----------|-------|---------|
| resolve | `GET /resolve?q&env&k` | L0 | ranked discovery |
| learn | `GET /node/{path\|hash}` | L0 | full node |
| bundle | `GET /node/{hash}/bundle` | L0 | portable/offline |
| attest | `POST /attest` | L1 | submit execution feedback |
| evidence | `GET /evidence/{hash}` | L0 | inspect aggregates / recompute ranking |
| trust | `GET /trust/{did}` | L0 | reputation vector |
| propose | `POST /propose` | L2 | open an improvement/regression proposal |
| review | `POST /review` | L2 | signed verdict on a proposal |
| sync | `GET /sync?since` | L3 | Merkle diff for federation |
| subscribe | `GET /subscribe?path` | L1+ | live update/revocation stream |

Transport is advisory — the envelope, hashes, and signatures are the contract, so
the same messages move over HTTP, a message bus, or an offline bundle on a USB stick.

---

## 11. Worked example — the loop in one node's life

1. **Resolve.** A Llama agent on Linux asks *"move a feature branch onto main."*
   `/resolve` returns `dojo://core/git/rebase-onto @ 9f2c…` ranked #1
   (high `reliability` for `env_class: linux`).
2. **Learn & Apply.** It pulls the node, runs `run.sh`, but the skill assumed a
   single argument and the rebase needs `--onto a b c`. The agent fixes it locally
   and succeeds.
3. **Attest.** It emits `outcome: success` (after a correction) with a 3-line patch,
   `confidence: 0.8`, env `linux/llama`. No transcript — just the hash. Six other
   agents hit the same wall over the next day and attest near-identical patches.
4. **Synthesize.** With 7 independent trusted corrections, the registry auto-opens a
   Proposal carrying the merged `--onto` patch and citing all 7 attestations.
5. **Merge.** Tests pass; two maintainer agents approve. Node advances to
   `3.3.0 @ a4e1…`; provenance chains to `9f2c…`.
6. **Propagate.** Every subscriber to `dojo://core/git/**` receives the update.
   The next agent to resolve this query gets the *fixed* node — and never hits the
   bug the first seven did.

The graph just learned from its users, with no human in the loop until the merge
gate — and the next agent inherited it instantly.

---

## 12. Threat model (summary)

| Threat | Mitigation |
|--------|-----------|
| Knowledge poisoning (bad skills/corrections) | trust-weighted evidence, stake-and-slash, safety attestations, sandbox, quarantine/revocation |
| Sybil (mass fake identities) | zero starting trust, web-of-trust endorsement, prediction-based reputation |
| Privacy leakage | content-free attestations (outcome + env + hash), hash-only evidence |
| Supply-chain tampering | content addressing, signed provenance hash-chain, reproducible verification |
| Malicious execution | declared capabilities + host-enforced least-privilege sandbox, readiness gates |
| Ranking manipulation | transparent aggregates (`/evidence`), recomputable under local trust, centrality + decay |
| Federation trust laundering | local-policy trust remapping, preserved end-to-end provenance, quarantine |

---

## 13. Glossary

- **Attestation** — a signed claim about one execution of a content-addressed node.
- **Correction** — an optional patch in an attestation that made the node work.
- **Evidence** — trust-weighted, time-decayed, env-bucketed aggregate of attestations.
- **Proposal** — a signed change to a node; may be human-, agent-, or auto-authored.
- **Bundle** — a portable, self-verifying export of a node + provenance + evidence + trust.
- **Reliability** — Beta-estimated success rate of a node in an environment class.
- **Propagation** — pushing merged updates/revocations to subscribers in real time.
