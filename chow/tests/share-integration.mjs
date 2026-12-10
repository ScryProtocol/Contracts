// Deliberately local-only: disposable accounts exercise the real Worker and D1 database.
import assert from "node:assert/strict";
import { call, origin, appUrl } from "./local-http.mjs";
import { endPlus, givePlus } from "./plus-http.mjs";

// A group's own page (/g/<id>) and the tags an invite or shared link unfurls with: open for a listed group, for an
// unlisted one only with its invite code, never more than the public listing, and gone with the group.

const tag = crypto.randomUUID();
const signup = await call("/api/auth", { action: "signup", email: `share-${tag}@example.test`, password: "A local QA password " + tag });
assert.equal(signup.status, 200);
const cookie = signup.cookie;
async function chow(action, fields = {}) {
  const headers = { Connection: "close", Cookie: cookie };
  if (action) { headers["Content-Type"] = "application/json"; headers.Origin = origin; }
  const res = await fetch(appUrl("/api/chow"), { method: action ? "POST" : "GET", headers, ...(action ? { body: JSON.stringify({ action, ...fields }) } : {}) });
  return { status: res.status, data: await res.json() };
}
async function ok(action, fields) {
  const r = await chow(action, fields);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}
const page = async (path) => {
  const res = await fetch(appUrl(path), { headers: { Connection: "close" } });
  return { status: res.status, html: await res.text() };
};
const ogTitle = (html) => html.match(/<meta[^>]*property="og:title"[^>]*>/)?.[0] ?? "";

await ok("profile.save", { name: "Sam", color: "yolk", diners: [{ name: "Sam", diet: "Private food note" }] });
const settings = {
  description: "Big pots, small kitchen.", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  accepting: true, maxDiners: 6, weeklyPrice: 2500, currency: "GBP", nights: [1, 3],
  venue: { name: "Kitchen", address: "Secret exact address", area: "Camden", lat: 51.54123, lng: -0.14123 },
};
// Groups with a price on their spots run on their owner's chow host on the test server (tests/plus-http.mjs).
await givePlus(cookie);
const { groupId: listedId } = await ok("group.create", { ...settings, name: "Share supper " + tag.slice(0, 8), listed: true });
const { groupId: hiddenId } = await ok("group.create", { ...settings, name: "Hidden supper " + tag.slice(0, 8), listed: false });
const groups = (await ok()).groups;
const code = groups.find((g) => g.id === hiddenId).inviteCode;
assert.ok(code);

let r = await page(`/g/${listedId}`);
assert.equal(r.status, 200);
assert.match(ogTitle(r.html), new RegExp(`content="Share supper ${tag.slice(0, 8)}"`), "the group's name is the preview's title");
assert.match(r.html, /og:description/);
assert.match(r.html, /Around Camden/);
assert.match(r.html, /Big pots, small kitchen/);
assert.match(r.html, /Open in chow/);
assert.doesNotMatch(r.html, /Secret exact address/, "never the private address");
assert.doesNotMatch(r.html, /Private food note/, "never anyone's food notes");
assert.doesNotMatch(r.html, new RegExp(code), "never the invite code");
assert.doesNotMatch(r.html, /noindex/, "a listed group's page may be found");

r = await page(`/g/${hiddenId}`);
assert.equal(r.status, 404, "an unlisted group has no page without its invite");
r = await page(`/g/${hiddenId}?invite=wrong`);
assert.equal(r.status, 404);
r = await page(`/g/${hiddenId}?invite=${encodeURIComponent(code)}`);
assert.equal(r.status, 200, "with its invite code, the page shows");
assert.match(ogTitle(r.html), /Hidden supper/);
assert.match(r.html, /noindex/, "but is not for search engines");
r = await page(`/g/not-a-group`);
assert.equal(r.status, 404);
r = await page(`/g/${crypto.randomUUID()}`);
assert.equal(r.status, 404);

// The app's own address unfurls the same way for invite and shared links, and says nothing of groups otherwise.
r = await page(`/?invite=${encodeURIComponent(code)}`);
assert.equal(r.status, 200);
assert.match(ogTitle(r.html), /Hidden supper/, "an invite link pasted into a chat shows the group");
r = await page(`/?g=${listedId}`);
assert.equal(r.status, 200);
assert.match(ogTitle(r.html), /Share supper/);
r = await page(`/?g=${hiddenId}`);
assert.equal(r.status, 200);
assert.doesNotMatch(r.html, /Hidden supper/, "a shared link to an unlisted group gives nothing away");
r = await page(`/`);
assert.equal(r.status, 200);
assert.doesNotMatch(r.html, /Share supper|Hidden supper/);

// A closed group is history: its page goes with it.
await ok("group.close", { groupId: listedId });
r = await page(`/g/${listedId}`);
assert.equal(r.status, 404);
await endPlus();
console.log("Share integration passed: a listed group's page with its preview tags and nothing private, an unlisted one's only by invite and unindexed, invite and shared links unfurling from the app's address, and a closed group's page gone.");
