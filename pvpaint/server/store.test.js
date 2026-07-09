import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore } from "./store.js";

function tmpFile() {
  return join(mkdtempSync(join(tmpdir(), "pvp-")), "deep", "db.json");
}

test("fresh store has empty shape", () => {
  const s = createStore(tmpFile());
  assert.deepEqual(s.data, { users: {}, tokens: {}, matches: [] });
});

test("flush writes, createStore reloads", () => {
  const file = tmpFile();
  const s = createStore(file);
  s.data.users.u1 = { id: "u1", username: "bob" };
  s.data.tokens.t1 = "u1";
  s.flush();
  assert.equal(existsSync(file), true);
  const s2 = createStore(file);
  assert.equal(s2.data.users.u1.username, "bob");
  assert.equal(s2.data.tokens.t1, "u1");
});

test("legacy Elo fields migrate to MMR without losing ratings", () => {
  const file = tmpFile();
  const seed = createStore(file);
  seed.flush();
  writeFileSync(file, JSON.stringify({
    users: { u1: { id: "u1", username: "bob", drawerElo: 1777, criticElo: 1333 } },
    tokens: {},
    matches: [],
  }));
  const store = createStore(file);
  assert.equal(store.data.users.u1.drawerMmr, 1777);
  assert.equal(store.data.users.u1.criticMmr, 1333);
  assert.equal(store.data.users.u1.drawerElo, undefined);
  assert.equal(store.data.users.u1.criticElo, undefined);
});

test("missing file falls back to empty", () => {
  const file = tmpFile();
  const s = createStore(file);
  s.flush();
  rmSync(file);
  const s2 = createStore(file);
  assert.deepEqual(s2.data.matches, []);
});

test("addMatch caps at 100 newest-first", () => {
  const s = createStore(tmpFile());
  for (let i = 0; i < 105; i++) s.addMatch({ id: `m${i}` });
  assert.equal(s.data.matches.length, 100);
  assert.equal(s.data.matches[0].id, "m104");
  s.flush();
});

test("save debounces then persists", async () => {
  const file = tmpFile();
  const s = createStore(file);
  s.data.users.u = { id: "u" };
  s.save();
  s.save();
  await new Promise((r) => setTimeout(r, 400));
  assert.match(readFileSync(file, "utf8"), /"u"/);
});
