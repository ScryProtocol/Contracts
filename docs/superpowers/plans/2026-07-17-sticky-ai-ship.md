# Sticky AI Ship Pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make sticky-ai simple to start, production ready, and give it its missing signature moment, per `docs/superpowers/specs/2026-07-17-sticky-ai-ship-design.md`.

**Architecture:** All work happens inside `/workspaces/Contracts/sticky-ai` (its own git repo, no remote). History is rebuilt first so per-task commits land on a clean base. Server hardening is TDD against `test/server.test.mjs`. The celebration is a dependency-free DOM helper in `App.jsx` verified by a Playwright drive.

**Tech Stack:** Node 22/24, Vite 8, React 19, node:test, Playwright (via `/home/codespace/.npm/_npx/f15a2c6009a805b8/node_modules/playwright`), Docker.

## Global Constraints

- Working directory for every task: `/workspaces/Contracts/sticky-ai`.
- Node engines: `^20.19.0 || >=22.12.0` (package.json, already set).
- Production server must remain dependency-free (no new npm deps anywhere).
- No visual redesign — the existing design system stays as-is.
- Celebration must be skipped under `prefers-reduced-motion: reduce`.
- "Made it" column is identified by `column.id === "done"`.

---

### Task 1: Rebuild git history without node_modules

**Files:**
- Modify: `.git` (re-init), no source files.
- Delete: `scale_fonts.py` (one-off script, output already applied to styles.css).

**Interfaces:**
- Produces: a repo whose single `main` root commit contains the current tree (minus ignored files), onto which Tasks 2-6 commit normally.

- [ ] **Step 1: Verify nothing in the old commit is missing from the working tree**

```bash
cd /workspaces/Contracts/sticky-ai
git diff HEAD --stat -- . ':(exclude)node_modules' | tail -3   # only expected modifications
git ls-tree -r HEAD --name-only | grep -v '^node_modules/' 
```
Expected: the non-node_modules tracked files are `.gitignore`, `PLAN.md`, `README.md`, `index.html`, `package.json`, `package-lock.json`, `src/*`, `styles.css`, `vite.config.js` — all present (possibly newer) in the working tree. If anything tracked is ABSENT from the working tree, STOP and report.

- [ ] **Step 2: Delete the leftover script and re-init**

```bash
cd /workspaces/Contracts/sticky-ai
rm scale_fonts.py
rm -rf .git
git init -b main
git add -A
git status --short | grep node_modules && echo "FAIL: node_modules staged" || echo "clean"
```
Expected: `clean` (`.gitignore` already excludes `node_modules/`, `dist/`, `.env*`).

- [ ] **Step 3: Initial commit and size check**

```bash
git commit -m "feat: Sticky AI — production-deployable interactive demo

Vite+React board with simulated AI runs, dependency-free hardened
static server, Docker image, compose file, CI, and server smoke tests.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
du -sh .git
git status --short
```
Expected: `.git` well under 10 MB (was ~140 MB); `git status --short` empty.

---

### Task 2: Probe endpoints answer GET/HEAD only

**Files:**
- Modify: `server.mjs:112-126` (move method gate above probe routes)
- Test: `test/server.test.mjs`

**Interfaces:**
- Consumes: `createAppServer({ distDir, logger })` from `server.mjs` (unchanged signature).
- Produces: `POST /healthz` → 405 with `Allow: GET, HEAD`; GET probes unchanged.

- [ ] **Step 1: Write the failing test** — append to `test/server.test.mjs`:

```js
test("probes reject state-changing methods", async () => {
  const post = await fetch(`${origin}/healthz`, { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test 2>&1 | tail -12`
Expected: 1 failing test — status 200 !== 405.

- [ ] **Step 3: Move the method gate above the probes in `server.mjs`**

Current order in `createAppServer`: healthz → readyz → method gate. Rearrange to:

```js
    if (!["GET", "HEAD"].includes(request.method || "")) {
      json(response, 405, { error: "method_not_allowed" }, { Allow: "GET, HEAD" });
      return;
    }

    if (url.pathname === "/healthz") {
      json(response, 200, { status: "ok", service: packageJson.name, version: packageJson.version });
      return;
    }

    if (url.pathname === "/readyz") {
      const ready = existsSync(resolve(root, "index.html"));
      json(response, ready ? 200 : 503, { status: ready ? "ready" : "not_ready" });
      return;
    }
```

- [ ] **Step 4: Run tests to verify all pass**

Run: `node --test 2>&1 | tail -12`
Expected: all tests pass (existing "supports HEAD and rejects state-changing methods" still green).

- [ ] **Step 5: Commit**

```bash
git add server.mjs test/server.test.mjs
git commit -m "fix(server): method-gate probes — GET/HEAD only everywhere

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: Crash-proof static serving + traversal/compression regression tests

**Files:**
- Modify: `server.mjs:143-206` (wrap post-resolve static section in try/catch)
- Test: `test/server.test.mjs`

**Interfaces:**
- Produces: filesystem race during stat/stream setup → `500 {"error":"internal_error"}`, process survives. Traversal/null-byte/compression behavior locked by tests.

- [ ] **Step 1: Write the regression tests** — append to `test/server.test.mjs`:

```js
test("rejects traversal and null-byte paths without leaking files", async () => {
  const traversal = await fetch(`${origin}/%2e%2e/%2e%2e/etc/passwd`);
  assert.equal(traversal.status, 400);
  assert.deepEqual(await traversal.json(), { error: "bad_request" });

  const nullByte = await fetch(`${origin}/%00index.html`);
  assert.equal(nullByte.status, 400);
});

test("negotiates brotli and gzip compression on assets", async () => {
  const index = await (await fetch(origin)).text();
  const assetPath = index.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(assetPath, "index should reference the JS bundle");

  const brotli = await fetch(`${origin}${assetPath}`, { headers: { "Accept-Encoding": "br" } });
  assert.equal(brotli.headers.get("content-encoding"), "br");
  assert.equal(brotli.headers.get("vary"), "Accept-Encoding");

  const gzip = await fetch(`${origin}${assetPath}`, { headers: { "Accept-Encoding": "gzip" } });
  assert.equal(gzip.headers.get("content-encoding"), "gzip");

  const identity = await fetch(`${origin}${assetPath}`, { headers: { "Accept-Encoding": "identity" } });
  assert.equal(identity.headers.get("content-encoding"), null);
  assert.ok(Number(identity.headers.get("content-length")) > 0);
});
```

- [ ] **Step 2: Run tests — expect these to already PASS (regression locks), note any failure**

Run: `node --test 2>&1 | tail -14`
Expected: PASS (behavior already exists; the tests pin it). If one fails, the server has a real bug — fix before proceeding.

- [ ] **Step 3: Wrap the static-serve section against filesystem races**

In `createAppServer`, everything after the `resolveRequestFile` result check reads the filesystem (`statSync`, `createReadStream`) with no try/catch — a file deleted between resolve and stat throws and kills the process. Wrap from `const stats = statSync(result.filePath);` through the final `stream.pipe(response)` in:

```js
    try {
      // existing code: statSync … pipe(response)
    } catch (error) {
      logger?.error?.("Static response failed", error);
      if (!response.headersSent) json(response, 500, { error: "internal_error" });
      else response.destroy(error);
    }
```

(Indent the existing block one level; no logic changes inside it.)

- [ ] **Step 4: Run the full suite**

Run: `node --test 2>&1 | tail -14`
Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add server.mjs test/server.test.mjs
git commit -m "fix(server): survive filesystem races; lock traversal + compression behavior in tests

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: Delivery celebration when work lands in Made it

**Files:**
- Modify: `src/App.jsx` (add `celebrate` helper; wire into `moveNote` and `startAutoListRun`)
- Modify: `styles.css` (`.confetti-burst` block)

**Interfaces:**
- Consumes: `colors` map from `src/data.js` (already imported in App.jsx).
- Produces: `celebrate(origin?: {x:number, y:number})` module-level helper; `moveNote(id, destination, origin?)` gains an optional third parameter.

- [ ] **Step 1: Add the helper to `src/App.jsx`** (module scope, after the `uid` helper):

```jsx
const reducedMotion = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const celebrate = (origin) => {
  if (reducedMotion() || typeof document === "undefined") return;
  const host = document.createElement("div");
  host.className = "confetti-burst";
  host.style.left = `${origin?.x ?? window.innerWidth / 2}px`;
  host.style.top = `${origin?.y ?? Math.max(130, window.innerHeight * 0.3)}px`;
  const palette = Object.values(colors);
  const pieces = 14;
  let alive = pieces;
  for (let index = 0; index < pieces; index += 1) {
    const piece = document.createElement("i");
    piece.style.background = palette[index % palette.length];
    const angle = (Math.PI * 2 * index) / pieces + Math.random() * 0.55;
    const distance = 58 + Math.random() * 88;
    const drift = Math.cos(angle) * distance;
    const rise = Math.sin(angle) * distance - 44;
    const spin = 220 + Math.random() * 400;
    const animation = piece.animate(
      [
        { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${drift}px, ${rise + 92}px) rotate(${spin}deg)`, opacity: 0 },
      ],
      { duration: 720 + Math.random() * 360, easing: "cubic-bezier(.15,.82,.35,1)", fill: "forwards" },
    );
    animation.onfinish = () => { piece.remove(); alive -= 1; if (!alive) host.remove(); };
    host.appendChild(piece);
  }
  document.body.appendChild(host);
  setTimeout(() => host.remove(), 2200);
};
```

- [ ] **Step 2: Wire into `moveNote`** — change the signature and celebrate on landing in `done`:

```jsx
  const moveNote = (id, destination, origin) => {
    const note = state.notes.find((item) => item.id === id); if (!note || note.column === destination) return;
    const from = state.columns.find((item) => item.id === note.column)?.title; const to = state.columns.find((item) => item.id === destination)?.title;
    updateNote(id, (draft) => { draft.column = destination; draft.comments += 1; draft.thread.push({ person: "zoe", time: "Just now", text: "Zoë moved this note.", event: `Moved from ${from} → ${to}` }); }); notify(`Moved to ${to}`);
    if (destination === "done") celebrate(origin);
    const smartColumn = state.columns.find((item) => item.id === destination && item.autoAI?.enabled);
    if (smartColumn && note.agent?.status !== "working") startAutoListRun({ ...note, column: destination }, smartColumn);
  };
```

In `BoardView`, pass the drop point — the `onDrop` handler currently calls `moveNote(dragId || event.dataTransfer.getData("text/plain"), column.id)`; change to:

```jsx
          onDrop={(event) => { event.preventDefault(); moveNote(dragId || event.dataTransfer.getData("text/plain"), column.id, { x: event.clientX, y: event.clientY }); setDragOver(null); }}
```

(`BoardView` receives `moveNote` via props; no other call sites change — `ThreadPanel`'s status select and `resolveAgentRun` keep the two-argument form.)

- [ ] **Step 3: Wire into `startAutoListRun`** — celebrate only when the note actually moved into `done`. In the stage callback, next to the existing `let destinationName = "";` add `let movedToDone = false;`. Where the destination is applied, change:

```jsx
              if (destination) { draft.column = destination.id; destinationName = destination.title; }
```

to:

```jsx
              if (destination) { draft.column = destination.id; destinationName = destination.title; movedToDone = destination.id === "done"; }
```

and change the notify line:

```jsx
        if (finished) notify(`${agent.name} delivered “${note.title}”${destinationName ? ` → ${destinationName}` : ""}`);
```

to:

```jsx
        if (finished) {
          notify(`${agent.name} delivered “${note.title}”${destinationName ? ` → ${destinationName}` : ""}`);
          if (movedToDone) celebrate();
        }
```

(No double-fire with `moveNote`: the auto-run sets `draft.column` directly and never calls `moveNote`.)

- [ ] **Step 4: Add the CSS block** — append to the "Agent attention system" area of `styles.css` (top z-index in the file is 110; confetti sits above everything):

```css
/* Delivery celebration */
.confetti-burst { position: fixed; z-index: 120; width: 0; height: 0; pointer-events: none; }
.confetti-burst i { position: absolute; width: 8px; height: 12px; border-radius: 2px; box-shadow: 0 1px 2px rgba(38,34,28,.18); will-change: transform, opacity; }
```

- [ ] **Step 5: Build and drive it with Playwright**

```bash
npm run build && (PORT=4173 node server.mjs &) && sleep 1
```

Write `/tmp/claude-1000/-workspaces-Contracts/a6b3e2a0-088b-40fe-8138-233bb53efe70/scratchpad/confetti.cjs`:

```js
const { chromium } = require("/home/codespace/.npm/_npx/f15a2c6009a805b8/node_modules/playwright");
(async () => {
  const browser = await chromium.launch();
  // Normal motion: drag a note into Made it → confetti appears
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto("http://127.0.0.1:4173", { waitUntil: "networkidle" });
  const note = page.locator(".note-card", { hasText: "Write friendlier notifications" });
  const done = page.locator(".column", { hasText: "MADE IT" }).locator(".column-notes");
  await note.dragTo(done);
  await page.waitForTimeout(200);
  const bursts = await page.locator(".confetti-burst i").count();
  await page.waitForTimeout(2600);
  const cleaned = await page.locator(".confetti-burst").count();
  console.log(`burst pieces: ${bursts} (expect >0), after cleanup: ${cleaned} (expect 0)`);

  // Reduced motion: same drag → no confetti
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const calm = await context.newPage();
  await calm.goto("http://127.0.0.1:4173", { waitUntil: "networkidle" });
  await calm.locator(".note-card", { hasText: "Write friendlier notifications" }).dragTo(calm.locator(".column", { hasText: "MADE IT" }).locator(".column-notes"));
  await calm.waitForTimeout(300);
  console.log(`reduced-motion pieces: ${await calm.locator(".confetti-burst i").count()} (expect 0)`);
  await browser.close();
})();
```

Run: `node <scratchpad>/confetti.cjs`
Expected: `burst pieces: 14 (expect >0), after cleanup: 0 (expect 0)` and `reduced-motion pieces: 0 (expect 0)`. Kill the background server afterwards.

- [ ] **Step 6: Commit**

```bash
git add src/App.jsx styles.css
git commit -m "feat(board): confetti celebration when work lands in Made it

Fires on drag-drop, status change, and Auto AI delivery into the done
list. Web Animations API on transient nodes, no deps, skipped under
prefers-reduced-motion.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 5: Enforce the Node engine floor

**Files:**
- Create: `.npmrc`

**Interfaces:**
- Produces: `npm ci`/`npm install` on Node < 20.19 fails immediately with the engines message instead of a late Vite error.

- [ ] **Step 1: Create `.npmrc`**

```ini
engine-strict=true
```

- [ ] **Step 2: Verify installs still work on this Node**

Run: `npm ci --dry-run 2>&1 | tail -2`
Expected: no EBADENGINE error (current Node is 24.11.1, satisfies `>=22.12.0`).

- [ ] **Step 3: Commit**

```bash
git add .npmrc
git commit -m "chore: enforce Node engine floor at install time

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 6: CI boots the built image

**Files:**
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: image tag `sticky-ai:ci` from the existing build step.
- Produces: CI fails if the shipped container doesn't serve `/healthz` and `/`.

- [ ] **Step 1: Extend the workflow** — replace the last step of `.github/workflows/ci.yml` so the job ends with:

```yaml
      - run: docker build --tag sticky-ai:ci .
      - name: Container smoke test
        run: |
          docker run -d --rm --name sticky-smoke -p 3000:3000 sticky-ai:ci
          for i in $(seq 1 30); do
            if curl -fsS http://127.0.0.1:3000/healthz > /dev/null; then break; fi
            [ "$i" = 30 ] && { docker logs sticky-smoke; exit 1; }
            sleep 1
          done
          curl -fsS http://127.0.0.1:3000/healthz
          curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/ | grep -q 200
          docker stop sticky-smoke
```

- [ ] **Step 2: Validate the workflow YAML parses**

Run: `node -e "const y=require('fs').readFileSync('.github/workflows/ci.yml','utf8'); console.log(y.includes('Container smoke test') ? 'present' : 'missing')"`
Expected: `present` (full YAML validation happens in Task 7's local equivalent: we run the same commands locally).

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: boot the built image and smoke /healthz and /

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 7: Full verification

**Files:** none (verification only).

- [ ] **Step 1: Full local check**

Run: `npm run check 2>&1 | tail -16`
Expected: build succeeds; all tests pass (8 tests: 5 original + probe-method + traversal + compression).

- [ ] **Step 2: Local run of the CI container smoke**

```bash
docker build --tag sticky-ai:ci . && docker run -d --rm --name sticky-smoke -p 3100:3000 sticky-ai:ci
sleep 2 && curl -fsS http://127.0.0.1:3100/healthz && curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3100/
docker stop sticky-smoke
```
Expected: `{"status":"ok",...}` and `200`.

- [ ] **Step 3: Fresh-clone start-path simulation**

```bash
git clone /workspaces/Contracts/sticky-ai /tmp/claude-1000/-workspaces-Contracts/a6b3e2a0-088b-40fe-8138-233bb53efe70/scratchpad/clone-test
cd <clone> && npm ci && (PORT=4321 npm start &) && sleep 8 && curl -fsS http://127.0.0.1:4321/healthz
```
Expected: healthz 200 from a cold clone. Kill the server and remove the clone afterwards.

- [ ] **Step 4: Final screenshots + zero-console-error drive**

Re-run the screenshot drive from exploration (board, note, control room, runtime, mobile) against the rebuilt app; confirm `errors: none` and visuals unchanged apart from the new celebration.

- [ ] **Step 5: Confirm repo end state**

```bash
git status --short   # empty
git log --oneline    # 6 commits: init + 5 task commits
du -sh .git          # a few MB
```
