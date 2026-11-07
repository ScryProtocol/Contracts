import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { changeGroup, createGroup, keepMascot, profileSchema, publicGroup } from "../app/lib/domain.ts";
import { DEFAULT_MASCOT, MASCOTS, MASCOT_IDS, isMascot, mascotId } from "../app/lib/mascots.ts";
import { changeDemoGroups, withDemoGroups } from "../app/lib/demo-groups.ts";

const art = new URL("../public/mascots/", import.meta.url);
const one = { name: "Ada", color: "yolk", mascot: "crumb", diners: [{ id: "ada", name: "Ada", diet: "No peanuts" }] };
// Saved before characters existed: no mascot field at all.
const two = { name: "Mo & Eli", color: "soda", diners: [{ id: "mo", name: "Mo", diet: "Vegetarian" }, { id: "eli", name: "Eli", diet: "No dairy" }] };
const settings = (patch = {}) => ({
  name: "Supper", description: "Dinner together", area: "Camden", color: "matcha",
  eligibility: "mixed", contributionRule: "household", listed: true, accepting: true,
  maxDiners: 6, weeklyPrice: 2500, currency: "GBP", nights: [0, 1, 2, 3, 4],
  venue: { name: "Ada's", address: "42 Private Road", area: "Camden", lat: 51.54312, lng: -0.14222 }, ...patch,
});

test("five characters, Simmer first and the default, each drawn by its original artwork", () => {
  assert.deepEqual([...MASCOT_IDS], ["simmer", "pip-and-poppy", "brew", "radi", "crumb"]);
  assert.equal(DEFAULT_MASCOT, "simmer");
  assert.deepEqual(Object.keys(MASCOTS).sort(), [...MASCOT_IDS].sort());
  assert.deepEqual(MASCOT_IDS.map(id => MASCOTS[id].name), ["Simmer", "Pip & Poppy", "Brew", "Radi", "Crumb"]);
  for (const id of MASCOT_IDS) {
    assert.equal(MASCOTS[id].src, `/mascots/${id}.svg`);
    const file = new URL(`${id}.svg`, art);
    assert.ok(existsSync(file), `${id} artwork exists`);
    // The picker's words match the artwork's own title ("Pip and Poppy" is drawn with "and").
    const title = /<title[^>]*>([^<]*)<\/title>/.exec(readFileSync(file, "utf8"))?.[1];
    assert.equal(title, `${MASCOTS[id].name.replace("&", "and")}, ${MASCOTS[id].kind}`);
  }
});

test("profiles saved before characters, and anything unknown, show Simmer", () => {
  for (const id of MASCOT_IDS) assert.equal(mascotId(id), id);
  for (const v of [undefined, null, "", "Simmer", "SIMMER", " simmer", "dragon", "toString", "__proto__", 0, {}, ["simmer"]]) {
    assert.equal(isMascot(v), false, JSON.stringify(v));
    assert.equal(mascotId(v), "simmer", JSON.stringify(v));
  }
});

test("the server accepts the five characters, lets an older client omit one and rejects any other value", () => {
  const fields = { name: "Ada", color: "yolk", diners: [{ name: "Ada", diet: "" }] };
  for (const id of MASCOT_IDS) assert.equal(profileSchema.parse({ ...fields, mascot: id }).mascot, id);
  assert.equal("mascot" in profileSchema.parse(fields), false, "an omitted character isn't invented");
  for (const bad of ["dragon", "", "Simmer", " simmer", "pip & poppy", "pip-and-poppy ", null, 0, true, ["simmer"], { id: "simmer" }]) {
    const result = profileSchema.safeParse({ ...fields, mascot: bad });
    assert.equal(result.success, false, JSON.stringify(bad));
    assert.deepEqual(result.error.issues.map(i => i.path.join(".")), ["mascot"]);
    assert.match(result.error.issues[0].message, /Simmer, Pip & Poppy, Brew, Radi or Crumb/);
  }
});

test("saving without a character keeps the saved one; a new choice replaces it", () => {
  assert.equal(keepMascot(undefined, { ...one, mascot: "radi" }), "radi", "older client: choice preserved");
  assert.equal(keepMascot("brew", { ...one, mascot: "radi" }), "brew");
  assert.equal(keepMascot("radi", null), "radi", "first save");
  assert.equal(keepMascot(undefined, null), undefined);
  assert.equal(keepMascot(undefined, two), undefined, "an existing profile without a character stays without one");
  assert.equal(mascotId(keepMascot(undefined, two)), "simmer", "...and so shows Simmer");
  assert.equal(keepMascot(undefined, { ...two, mascot: "dragon" }), undefined, "an unknown stored value is never saved again");
});

test("members carry their household's character; names, colours, diner IDs and membership rules are unchanged", () => {
  let g = createGroup("owner", one, settings());
  g = changeGroup(g, "couple", two, "group.request", { inviteCode: g.inviteCode });
  g = changeGroup(g, "owner", one, "request.approve", { userId: "couple" }, two);
  const [owner, couple] = g.members;
  assert.deepEqual([owner.mascot, owner.name, owner.color, owner.diners.map(d => d.id), owner.role], ["crumb", "Ada", "yolk", ["ada"], "owner"]);
  assert.equal("mascot" in couple, false);
  assert.equal(mascotId(couple.mascot), "simmer");
  assert.deepEqual([couple.name, couple.color, couple.diners.map(d => d.id), couple.role], ["Mo & Eli", "soda", ["mo", "eli"], "member"]);
  // A character changes nothing about who fits.
  const singles = createGroup("owner", one, settings({ eligibility: "singles" }));
  assert.throws(() => changeGroup(singles, "couple", { ...two, mascot: "pip-and-poppy" }, "group.request", { inviteCode: singles.inviteCode }), /rule/);
  // Public listings still never include members.
  assert.ok(!JSON.stringify(publicGroup(g)).includes("crumb"));
});

test("practice groups show your current character, and Simmer for the practice host and older profiles", () => {
  const groupId = "sample:peckham-potluck";
  let groups = changeDemoGroups([], "user-a", one, "group.request", { groupId });
  groups = changeDemoGroups(groups, "user-a", one, "demo.approve", { groupId });
  const members = profile => withDemoGroups({ user: { id: "user-a", name: "Ada" }, profile, listings: [], groups: [], inviteGroup: null }, groups).groups[0].members;
  const me = profile => members(profile).find(m => m.userId === "user-a");
  assert.equal(me(one).mascot, "crumb");
  assert.equal(me({ ...one, mascot: "radi" }).mascot, "radi", "follows the profile, not the snapshot taken on joining");
  const legacy = { name: one.name, color: one.color, diners: one.diners };
  assert.equal(me(legacy).mascot, "simmer");
  assert.deepEqual([me(legacy).name, me(legacy).color, me(legacy).diners.map(d => d.id)], ["Ada", "yolk", ["ada"]]);
  assert.equal(mascotId(members(one).find(m => m.userId === "demo:host").mascot), "simmer");
});
