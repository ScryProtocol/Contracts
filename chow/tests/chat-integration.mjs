// Deliberately local-only: disposable accounts exercise the real Worker and D1 database.
import assert from "node:assert/strict";
import { call, origin, appUrl } from "./local-http.mjs";

// Chat out of the group document: a message is a row of its own, the bootstrap carries the last 50 with a count, the
// Chat tab pages older ones, and how far each account has read is kept per account, not per device.

const tag = crypto.randomUUID();
const cookies = {};
async function chow(who, action, fields = {}) {
  const headers = { Connection: "close", Cookie: cookies[who] };
  if (action) { headers["Content-Type"] = "application/json"; headers.Origin = origin; }
  const res = await fetch(appUrl("/api/chow"), { method: action ? "POST" : "GET", headers, ...(action ? { body: JSON.stringify({ action, ...fields }) } : {}) });
  return { status: res.status, etag: res.headers.get("ETag"), data: await res.json() };
}
async function ok(who, action, fields) {
  const r = await chow(who, action, fields);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
const older = async (who, q, extra = {}) => {
  const res = await fetch(appUrl("/api/messages") + "?" + new URLSearchParams(q), { headers: { Connection: "close", Cookie: cookies[who], ...extra } });
  return { status: res.status, data: await res.json() };
};
const seen = async (who, body, extra = {}) => {
  const res = await fetch(appUrl("/api/messages"), { method: "POST", headers: { Connection: "close", Cookie: cookies[who], "Content-Type": "application/json", Origin: origin, ...extra }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
};

for (const who of ["ann", "ben", "out"]) {
  const signup = await call("/api/auth", { action: "signup", email: `${who}-${tag}@example.test`, password: "A local QA password " + tag });
  assert.equal(signup.status, 200);
  cookies[who] = signup.cookie;
  await ok(who, "profile.save", { name: who, color: "yolk", diners: [{ name: who, diet: "" }] });
}
const { groupId } = await ok("ann", "group.create", {
  name: "Chat supper", description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed: false, accepting: true, maxDiners: 4, weeklyPrice: 0, currency: "GBP", nights: [0, 1, 2],
  venue: { name: "Kitchen", address: "Secret exact address", area: "Camden", lat: 51.54123, lng: -0.14123 },
});
const inviteCode = (await ok("ann")).groups[0].inviteCode;
await ok("ben", "group.request", { groupId, inviteCode, message: "Hi" });
const benId = (await ok("ben")).user.id;
await ok("ann", "request.approve", { groupId, userId: benId });

// Who may say what: members only, something, in an open group.
assert.equal((await chow("out", "chat.send", { groupId, text: "let me in" })).status, 403);
assert.equal((await chow("ann", "chat.send", { groupId, text: "   " })).status, 422);
assert.equal((await chow("ann", "chat.send", { groupId: crypto.randomUUID(), text: "hello?" })).status, 403);

// A message shows up for everyone on the next load, and the idle poll's ETag moves with it.
const before = await chow("ann");
await ok("ann", "chat.send", { groupId, text: "Dinner's at seven" });
const after = await chow("ann");
assert.notEqual(after.etag, before.etag, "a new message is a new answer");
const g = after.data.groups.find((x) => x.id === groupId);
assert.deepEqual(g.chat.map((m) => [m.name, m.text]), [["ann", "Dinner's at seven"]]);
assert.equal(g.chatTotal, 1);
assert.equal(g.chatSeen, g.chat[0].at, "said by you, seen by you");
const bens = (await ok("ben")).groups.find((x) => x.id === groupId);
assert.equal(bens.chat.length, 1);
assert.equal(bens.chatSeen, undefined, "Ben hasn't read it yet, on any device");

// Sixty more: the bootstrap carries the last fifty with the count, and the rest page in from a cursor, oldest first.
for (let i = 1; i <= 60; i++) await ok(i % 2 ? "ben" : "ann", "chat.send", { groupId, text: `message ${i}` });
const full = (await ok("ben")).groups.find((x) => x.id === groupId);
assert.equal(full.chatTotal, 61);
assert.equal(full.chat.length, 50, "the last fifty");
assert.equal(full.chat[49].text, "message 60");
assert.equal(full.chat[0].text, "message 11");
assert.ok(full.chat.every((m, i) => i === 0 || m.at >= full.chat[i - 1].at), "oldest first");
const first = full.chat[0];
const page = await older("ben", { groupId, beforeAt: String(first.at), beforeId: first.id });
assert.equal(page.status, 200, JSON.stringify(page.data));
assert.deepEqual(page.data.messages.map((m) => m.text), ["Dinner's at seven", ...Array.from({ length: 10 }, (_, i) => `message ${i + 1}`)]);
assert.equal(page.data.more, false, "that's the start");
assert.equal((await older("out", { groupId, beforeAt: String(first.at), beforeId: first.id })).status, 403, "members only");
assert.equal((await older("ben", { groupId: "nope", beforeAt: "1" })).status, 422);
assert.equal((await older("ben", { groupId })).status, 422, "a cursor is needed");

// Read up to here: per account, never backwards, and only from this site.
const last = full.chat[49];
assert.equal((await seen("ben", { groupId, at: last.at }, { Origin: "https://elsewhere.example" })).status, 403);
assert.equal((await seen("out", { groupId, at: last.at })).status, 403);
assert.equal((await seen("ben", { groupId, at: last.at })).status, 200);
assert.equal((await ok("ben")).groups.find((x) => x.id === groupId).chatSeen, last.at);
assert.equal((await seen("ben", { groupId, at: first.at })).status, 200);
assert.equal((await ok("ben")).groups.find((x) => x.id === groupId).chatSeen, last.at, "an older mark never winds it back");
assert.equal((await ok("ann")).groups.find((x) => x.id === groupId).chatSeen, full.chat.filter((m) => m.name === "ann").at(-1).at, "Ann's own mark is her last message");

// Messages stay with the group as history, and come with their writer's export.
const exported = await call("/api/auth?export=1", undefined, cookies.ben);
assert.equal(exported.status, 200);
assert.equal(exported.data.messages.length, 30);
assert.equal(exported.data.messages[0].group, "Chat supper");
console.log("Chat integration passed: members only, rows of their own moving the poll's ETag, the last fifty with a count, older pages from a cursor, read marks per account that never wind back, and messages in the writer's export.");
