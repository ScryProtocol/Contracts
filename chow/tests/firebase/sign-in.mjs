// Step 2 of scripts/firebase-tests.mjs: the Worker set up for Firebase, with tests/firebase/stub.mjs standing in for
// it. Deliberately local-only: disposable accounts on a database of the run's own.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { call, origin, appUrl } from "../local-http.mjs";

const stub = process.env.CHOW_FB_STUB;
const { tag, accounts: before } = JSON.parse(readFileSync(process.env.CHOW_FB_SEED, "utf8"));
const firebase = async (method, body) => {
  const res = await fetch(`${stub}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=test-api-key`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
};
const inbox = async (action, body) => {
  const res = await fetch(`${stub}/__test/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.equal(res.status, 200, `${action}: ${await res.text()}`);
};
const mailTo = async (email) => (await (await fetch(`${stub}/__test/mail?email=${encodeURIComponent(email)}`)).json()).mail;
const auth = (action, fields = {}, cookie = "", extra = {}) => call("/api/auth", { action, ...fields }, cookie, extra);
const chow = (cookie, action, fields = {}) => call("/api/chow", action ? { action, ...fields } : null, cookie);
const state = async (cookie) => (await chow(cookie)).data;
const signUp = async (email, password) => (await firebase("signUp", { email, password, returnSecureToken: true })).data;
const signIn = async (email, password) => (await firebase("signInWithPassword", { email, password, returnSecureToken: true })).data;
const household = (cookie, name) => chow(cookie, "profile.save", { name, color: "yolk", diners: [{ name, diet: "" }] });
const group = (listed, name = "Firebase supper") => ({
  name, description: "", area: "Camden", color: "matcha", eligibility: "mixed", contributionRule: "household",
  listed, accepting: true, maxDiners: 6, weeklyPrice: 0, currency: "GBP", nights: [0, 1, 2, 3, 4, 5, 6],
  venue: { name: "Kitchen", address: "1 Private Road", area: "Camden", lat: 51.54, lng: -0.14 },
});
const unsigned = (claims) => `${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.`;
const claimsOf = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());

// The browser is told how to sign in: Firebase's web config, and the stand-in's address since this is a test.
const anon = await state("");
assert.equal(anon.user, null);
assert.equal(anon.auth.firebase.projectId, "chow-test");
assert.equal(anon.auth.firebase.apiKey, "test-api-key");
assert.equal(anon.auth.firebase.emulator, stub);
assert.equal(anon.auth.move, undefined, "moving a ChatGPT account is only offered on that platform");

// New accounts are Firebase's to make: chow's own sign-up is shut.
assert.equal((await auth("signup", { email: `direct-${tag}@example.test`, password: "A direct password " + tag })).status, 409);

// --- Signing up: Firebase makes the user, chow the account. Nobody has confirmed the email, and nothing asks them to. ---
const ann = { email: `ann-${tag}@example.test`, password: "Ann's password " + tag };
const annUp = await signUp(ann.email, ann.password);
const annIn = await auth("firebase", { idToken: annUp.idToken, made: true });
assert.equal(annIn.status, 200, JSON.stringify(annIn.data));
assert.deepEqual({ created: annIn.data.created, verified: annIn.data.verified }, { created: true, verified: false });
assert.match(annIn.headers.get("Set-Cookie"), /HttpOnly/);
let annState = await state(annIn.cookie);
assert.ok(annState.user.id.startsWith("email:"));
assert.deepEqual({ email: annState.user.email, signIn: annState.user.signIn }, { email: ann.email, signIn: "firebase" });
assert.equal("confirm" in annState.user, false, "the app is told of nothing to confirm");
ann.id = annState.user.id;
// The same token again is the same account, not a second one.
const annAgain = await auth("firebase", { idToken: annUp.idToken });
assert.equal(annAgain.data.created, false);
assert.equal((await state(annAgain.cookie)).user.id, ann.id);
// chow keeps no password for it: the old door stays shut whatever is tried.
assert.equal((await auth("login", { email: ann.email, password: ann.password })).status, 401);
assert.equal((await auth("recover", { email: ann.email, password: "Another password " + tag, recoveryCode: "0".repeat(64) })).status, 401);
assert.equal((await auth("password", { current: ann.password, password: "Another password " + tag }, annIn.cookie)).status, 409, "its password is changed with Firebase, not here");

// --- Nothing waits for a confirmed email: the account works in full from the moment it is made. ---
assert.equal((await household(annIn.cookie, "Ann")).status, 200);
const mapped = await chow(annIn.cookie, "group.create", group(true, "Ann's on the map"));
assert.equal(mapped.status, 200, `a group goes on the map at once: ${JSON.stringify(mapped.data)}`);
const privately = await chow(annIn.cookie, "group.create", group(false));
assert.equal(privately.status, 200, "and so does one for people with the link");
const annGroup = privately.data.groupId;
const ontoMap = await chow(annIn.cookie, "group.update", { ...group(true), groupId: annGroup });
assert.equal(ontoMap.status, 200, `which goes on the map later just as freely: ${JSON.stringify(ontoMap.data)}`);
// Planning is switched off on this server (no provider key), and that is the only thing in its way.
const plan = await call("/api/recipe", { groupId: annGroup, brief: "A big pot of dal", portions: 4, minutes: 40 }, annIn.cookie);
assert.equal(plan.status, 503, `planning a recipe isn't held for the email: ${JSON.stringify(plan.data)}`);
assert.doesNotMatch(plan.data.error, /confirm/i);

// Bo, who happens to have confirmed (a link from Firebase, opened), hosts a group on the map; Cy, who hasn't, asks to
// join it straight off the map.
const bo = { email: `bo-${tag}@example.test`, password: "Bo's password " + tag };
await signUp(bo.email, bo.password);
await inbox("open-confirmation", { email: bo.email });
const boIn = await auth("firebase", { idToken: (await signIn(bo.email, bo.password)).idToken });
assert.deepEqual({ status: boIn.status, verified: boIn.data.verified, created: boIn.data.created }, { status: 200, verified: true, created: true });
await household(boIn.cookie, "Bo");
const listed = await chow(boIn.cookie, "group.create", group(true, "On the map"));
assert.equal(listed.status, 200, JSON.stringify(listed.data));
const boGroup = (await state(boIn.cookie)).groups.find((g) => g.id === listed.data.groupId);
const cy = { email: `cy-${tag}@example.test`, password: "Cy's password " + tag };
const cyIn = await auth("firebase", { idToken: (await signUp(cy.email, cy.password)).idToken, made: true });
assert.equal(cyIn.data.verified, false);
await household(cyIn.cookie, "Cy");
const stranger = await chow(cyIn.cookie, "group.request", { groupId: boGroup.id, message: "Hello", joiningRole: "cook" });
assert.equal(stranger.status, 200, `asking a group found on the map needs no confirmed email: ${JSON.stringify(stranger.data)}`);

// --- Confirming is Firebase's own business: chow notes it when a later token says so, and nothing changes. ---
assert.deepEqual((await mailTo(ann.email)).map((m) => m.type), [], "no confirmation mail is asked of Firebase for a new account");
await inbox("open-confirmation", { email: ann.email });
const annConfirmed = await auth("firebase", { idToken: (await signIn(ann.email, ann.password)).idToken });
assert.equal(annConfirmed.data.verified, true);
assert.equal((await state(annConfirmed.cookie)).user.id, ann.id);
assert.equal((await state(annIn.cookie)).user.id, ann.id, "the session from before is as good as it was");

// --- Tokens that prove nothing. ---
const good = claimsOf(annUp.idToken);
const refused = async (token, why) => { const r = await auth("firebase", { idToken: token }); assert.equal(r.status, 401, `${why}: ${r.status} ${JSON.stringify(r.data)}`); assert.equal(r.cookie, ""); };
await refused("not.a.token.at.all.really", "nonsense");
await refused(unsigned({ ...good, aud: "another-project", iss: "https://securetoken.google.com/another-project" }), "a token for another project");
await refused(unsigned({ ...good, exp: Math.floor(Date.now() / 1000) - 10 }), "an expired token");
await refused(unsigned({ ...good, sub: "nobody-" + tag, user_id: "nobody-" + tag }), "a token naming a user Firebase doesn't have");
await refused(unsigned({ ...good, email: undefined }), "a token with no email");
// A token signed with a key of the attacker's own, as a real one would be signed: here only unsigned ones are even looked at.
await refused(`${Buffer.from(JSON.stringify({ alg: "RS256", kid: "made-up", typ: "JWT" })).toString("base64url")}.${annUp.idToken.split(".")[1]}.${"A".repeat(342)}`, "a token with a made-up signature");
// And the stand-in is believed over loopback only: named by any other host, sign-in is refused outright.
// (fetch won't send a Host of the caller's choosing, so this one request is made by hand.)
const elsewhere = await new Promise((resolve, reject) => {
  const body = JSON.stringify({ action: "firebase", idToken: annUp.idToken });
  const req = httpRequest(appUrl("/api/auth"), { method: "POST", headers: { Host: "chow.example", Origin: "http://chow.example", "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), Connection: "close" } }, (res) => {
    let text = "";
    res.on("data", (chunk) => { text += chunk; });
    res.on("end", () => resolve({ status: res.statusCode, text }));
  });
  req.on("error", reject);
  req.end(body);
});
assert.equal(elsewhere.status, 503, `a visitor from outside never meets the stand-in: ${elsewhere.status} ${elsewhere.text}`);

// --- A new password, set with Firebase: every other device is signed out of chow at the next sign-in. ---
const elsewhereSession = await auth("firebase", { idToken: (await signIn(ann.email, ann.password)).idToken });
const calendarBefore = (await state(annConfirmed.cookie)).calendar;
ann.password = "Ann's second password " + tag;
const changed = await firebase("update", { idToken: (await signIn(ann.email, "Ann's password " + tag)).idToken, password: ann.password, returnSecureToken: true });
assert.equal(changed.status, 200);
await refused(annUp.idToken, "a token from before the password changed");
const annNew = await auth("firebase", { idToken: changed.data.idToken });
assert.equal(annNew.status, 200, JSON.stringify(annNew.data));
assert.equal((await state(elsewhereSession.cookie)).user, null, "the other device is signed out");
assert.equal((await state(annConfirmed.cookie)).user, null);
assert.equal((await state(annNew.cookie)).user.id, ann.id);
assert.notEqual((await state(annNew.cookie)).calendar, calendarBefore, "and the calendar link is a new one, as a new password always made it");
const cal = await fetch(origin + (await state(annNew.cookie)).calendar, { headers: { Connection: "close" } });
assert.equal(cal.status, 200);
assert.equal((await fetch(origin + calendarBefore, { headers: { Connection: "close" } })).status, 404, "the old calendar link is dead");
// Signing in again later changes nothing more.
const annLater = await auth("firebase", { idToken: (await signIn(ann.email, ann.password)).idToken });
assert.equal((await state(annNew.cookie)).user.id, ann.id, "a later sign-in ends no session");
assert.equal((await state(annLater.cookie)).calendar, (await state(annNew.cookie)).calendar);

// --- A new email, set with Firebase (the link sent to the new address is opened): chow's copy follows. ---
const annNext = `ann-next-${tag}@example.test`;
assert.equal((await firebase("sendOobCode", { requestType: "VERIFY_AND_CHANGE_EMAIL", idToken: (await signIn(ann.email, ann.password)).idToken, newEmail: annNext })).status, 200);
await inbox("open-email-change", { email: annNext });
const annMoved = await auth("firebase", { idToken: (await signIn(annNext, ann.password)).idToken });
assert.equal(annMoved.status, 200, JSON.stringify(annMoved.data));
assert.deepEqual({ id: (await state(annMoved.cookie)).user.id, email: (await state(annMoved.cookie)).user.email }, { id: ann.id, email: annNext });
ann.email = annNext;

// --- Accounts from before Firebase. ---
// old: signs in with the password chow kept, and is moved across as it does: the same account, now Firebase's to sign in.
const old = before.old;
const oldIn = await auth("login", { email: old.email, password: old.password });
assert.equal(oldIn.status, 200, JSON.stringify(oldIn.data));
let oldState = await state(oldIn.cookie);
assert.deepEqual({ id: oldState.user.id, signIn: oldState.user.signIn, household: oldState.profile.name }, { id: old.id, signIn: "firebase", household: "old household" });
assert.equal((await state(old.cookie)).user.id, old.id, "moving across signs nobody out");
assert.equal((await auth("login", { email: old.email, password: old.password })).status, 401, "chow has let go of the password");
const oldByFirebase = await auth("firebase", { idToken: (await signIn(old.email, old.password)).idToken });
assert.equal(oldByFirebase.status, 200, "and Firebase has it: the same email and password sign in there");
assert.deepEqual({ created: oldByFirebase.data.created, id: (await state(oldByFirebase.cookie)).user.id }, { created: false, id: old.id });
assert.equal((await auth("recover", { email: old.email, password: "Yet another password " + tag, recoveryCode: old.recoveryCode })).status, 401, "its recovery code is retired with the password");

// clash: Firebase already has this email under another password (someone's sign-in elsewhere, or someone else's guess).
const clash = before.clash;
const other = "A different password " + tag;
const squatter = await signUp(clash.email, other);
const clashOld = await auth("login", { email: clash.email, password: clash.password });
assert.equal(clashOld.status, 200, "the password chow kept still signs in");
assert.equal((await state(clashOld.cookie)).user.signIn, "password", "and stays chow's, since Firebase's is another");
// Not needing a confirmed email to use an account is one thing; being handed someone else's is another. Whoever holds
// that Firebase sign-in is shown the two ways in that prove the account is theirs, and no confirmation link is sent.
const unproven = await auth("firebase", { idToken: squatter.idToken });
assert.equal(unproven.status, 409, "holding a Firebase sign-in for the address is not owning the account");
assert.match(unproven.data.error, /already has a chow account/);
assert.match(unproven.data.error, /Forgot your password/);
assert.equal(unproven.data.code, undefined, "there is no confirmation step to send the browser to");
assert.equal(unproven.cookie, "");
assert.equal((await state(clashOld.cookie)).user.id, clash.id, "and the account is untouched by the attempt");
// The reset link goes to the address itself: opening it proves whose it is, sets a password of the owner's choosing
// (the squatter's stops working), and joins the two.
assert.equal((await auth("forgot", { email: clash.email })).status, 200);
const reclaimed = "A reclaimed password " + tag;
await inbox("open-reset", { email: clash.email, password: reclaimed });
await refused(squatter.idToken, "the squatter's token, once the address's owner has reset the password");
assert.equal((await firebase("signInWithPassword", { email: clash.email, password: other })).status, 400, "the squatter's password is gone too");
const proven = await auth("firebase", { idToken: (await signIn(clash.email, reclaimed)).idToken });
assert.equal(proven.status, 200, JSON.stringify(proven.data));
const clashState = await state(proven.cookie);
assert.deepEqual({ id: clashState.user.id, signIn: clashState.user.signIn, household: clashState.profile.name, created: proven.data.created }, { id: clash.id, signIn: "firebase", household: "clash household", created: false });
assert.equal((await state(clashOld.cookie)).user, null, "joining by a reset link ends the old sessions, as a reset always did");
assert.equal((await auth("login", { email: clash.email, password: clash.password })).status, 401, "and the old password");

// lost: forgot its password. chow gives Firebase someone to send the link to; opening it proves the address and joins the two.
const lost = before.lost;
assert.equal((await auth("forgot", { email: lost.email })).status, 200);
assert.equal((await auth("forgot", { email: `nobody-${tag}@example.test` })).status, 200, "the same answer for an address with no account");
assert.equal((await firebase("sendOobCode", { requestType: "PASSWORD_RESET", email: lost.email })).status, 200, "Firebase has a user to send the reset link to");
assert.equal((await firebase("sendOobCode", { requestType: "PASSWORD_RESET", email: `nobody-${tag}@example.test` })).status, 400);
assert.equal((await auth("login", { email: lost.email, password: lost.password })).status, 200, "until the link is opened the old password still works");
const found = "A found password " + tag;
await inbox("open-reset", { email: lost.email, password: found });
const lostIn = await auth("firebase", { idToken: (await signIn(lost.email, found)).idToken });
assert.equal(lostIn.status, 200, JSON.stringify(lostIn.data));
assert.deepEqual({ id: (await state(lostIn.cookie)).user.id, household: (await state(lostIn.cookie)).profile.name }, { id: lost.id, household: "lost household" });
assert.equal((await state(lost.cookie)).user, null, "a reset ends the sessions from before");

// code: resets with the recovery code saved at sign-up, and is moved across with the new password.
const code = before.code;
const recovered = "A recovered password " + tag;
const byCode = await auth("recover", { email: code.email, password: recovered, recoveryCode: code.recoveryCode });
assert.equal(byCode.status, 200, JSON.stringify(byCode.data));
assert.equal((await state(byCode.cookie)).user.signIn, "firebase");
// Then reset by email before it has ever signed in by Firebase: every session from before the reset ends, the one the
// move itself made included. (Once it didn't: nothing was noted at the move, so the first comparison was skipped.)
const resetAfterMove = "A reset-after-moving password " + tag;
await inbox("open-reset", { email: code.email, password: resetAfterMove });
const codeIn = await auth("firebase", { idToken: (await signIn(code.email, resetAfterMove)).idToken });
assert.equal(codeIn.status, 200, JSON.stringify(codeIn.data));
assert.equal((await state(byCode.cookie)).user, null, "a reset after moving across ends the sessions from before it");
assert.equal((await state(codeIn.cookie)).user.id, code.id);

// --- chow's own email, with a provider set (the stand-in takes the provider's place too). ---
const sentTo = async (email) => (await (await fetch(`${stub}/__test/sent?to=${encodeURIComponent(email)}`)).json()).sent;
const send = async () => {
  const res = await fetch(appUrl("/api/notices"), { method: "POST", headers: { Connection: "close", Authorization: `Bearer ${process.env.CHOW_NOTIFY_SECRET}` } });
  return { status: res.status, data: await res.json() };
};
// Cy, whose email nobody has confirmed, hosts a group of their own, and Bo asks to join it by its invite: a notice for Cy.
const cyGroupMade = await chow(cyIn.cookie, "group.create", group(false, "Cy's table"));
assert.equal(cyGroupMade.status, 200, JSON.stringify(cyGroupMade.data));
const cyGroup = (await state(cyIn.cookie)).groups.find((g) => g.id === cyGroupMade.data.groupId);
assert.equal((await chow(boIn.cookie, "group.request", { groupId: cyGroup.id, inviteCode: cyGroup.inviteCode, message: "Room for one more?", joiningRole: "cook" })).status, 200);
const run1 = await send();
assert.equal(run1.status, 200, JSON.stringify(run1.data));
assert.equal(run1.data.provider, "resend");
// Bo was told of Cy's request to join "On the map" (made earlier, straight off the map).
const boMail = await sentTo(bo.email);
assert.equal(boMail.length, 1, JSON.stringify(boMail.map((m) => m.subject)));
assert.match(boMail[0].subject, /Cy/);
assert.equal(boMail[0].key, "Bearer test-resend-key");
assert.equal(boMail[0].from, "chow <chow@example.test>");
const manage = /https?:\/\/\S+\/api\/notices\?prefs=1\S+/.exec(boMail[0].text)?.[0];
assert.ok(manage?.startsWith(origin), `every email carries the link to stop them, on the app's own address: ${manage}`);
assert.equal(boMail[0].headers["List-Unsubscribe"], `<${manage}>`, "and names it to the mail app, for its own unsubscribe button");
assert.equal(boMail[0].headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
// And Cy of Bo's: mail about a group goes to an address nobody has confirmed, like any other.
const cyMail = await sentTo(cy.email);
assert.equal(cyMail.length, 1, `mail about a group doesn't wait for a confirmed address: ${JSON.stringify(run1.data)}`);
assert.match(cyMail[0].subject, /Bo/);
assert.ok(/https?:\/\/\S+\/api\/notices\?prefs=1\S+/.test(cyMail[0].text), "with its link to stop them");
assert.equal(run1.data.skipped, 0, JSON.stringify(run1.data));
assert.equal((await send()).data.sent, 0, "nothing is sent twice");
// The link to stop emails: following it changes nothing (mail scanners follow links); pressing its button does.
assert.equal((await state(boIn.cookie)).user.notify, "all");
const looked = await fetch(manage, { headers: { Connection: "close" } });
assert.equal(looked.status, 200);
assert.match(await looked.text(), /<form method="post">/);
await fetch(manage, { method: "HEAD", headers: { Connection: "close" } });
assert.equal((await state(boIn.cookie)).user.notify, "all", "a visit alone stops nothing");
assert.equal((await fetch(manage.replace(/k=[a-f0-9]{8}/, "k=00000000"), { method: "POST", headers: { Connection: "close" } })).status, 404, "a wrong key stops nothing either");
assert.equal((await state(boIn.cookie)).user.notify, "all");
const pressed = await fetch(manage, { method: "POST", headers: { Connection: "close", "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
assert.equal(pressed.status, 200);
assert.equal((await state(boIn.cookie)).user.notify, "none", "the button, or a mail app's one-click unsubscribe, does");
assert.equal((await call("/api/auth", { action: "notify", notify: "all" }, boIn.cookie)).status, 200);

// --- Deleting. Proven with a Firebase sign-in a few minutes old at most; the Firebase user goes too only when chow made it. ---
const del = (cookie, body) => fetch(appUrl("/api/auth"), { method: "DELETE", headers: { Connection: "close", Cookie: cookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, data: await r.json() }));
assert.equal((await del(cyIn.cookie, { password: cy.password })).status, 422, "a password proves nothing here: Firebase keeps it");
assert.equal((await del(cyIn.cookie, { idToken: (await signIn(bo.email, bo.password)).idToken })).status, 401, "nor does someone else's sign-in");
const stale = claimsOf((await signIn(cy.email, cy.password)).idToken);
assert.equal((await del(cyIn.cookie, { idToken: unsigned({ ...stale, auth_time: stale.auth_time - 3600 }) })).status, 401, "nor one from an hour ago");
assert.equal((await state(cyIn.cookie)).user.email, cy.email, "still there after three refusals");
const owning = await del(cyIn.cookie, { idToken: (await signIn(cy.email, cy.password)).idToken });
assert.equal(owning.status, 409, "an owner hands the group over or closes it first, as ever");
assert.equal((await chow(cyIn.cookie, "group.close", { groupId: cyGroup.id })).status, 200);
const cyGone = await del(cyIn.cookie, { idToken: (await signIn(cy.email, cy.password)).idToken });
assert.deepEqual({ status: cyGone.status, signIn: cyGone.data.signIn }, { status: 200, signIn: "deleted" });
assert.equal((await state(cyIn.cookie)).user, null);
assert.equal((await firebase("signInWithPassword", { email: cy.email, password: cy.password })).status, 400, "the sign-in chow made went with it");
// clash's Firebase sign-in was there before chow joined it: the account goes, the sign-in stays.
const clashGone = await del(proven.cookie, { idToken: (await signIn(clash.email, reclaimed)).idToken });
assert.deepEqual({ status: clashGone.status, signIn: clashGone.data.signIn }, { status: 200, signIn: "kept" });
assert.equal((await firebase("signInWithPassword", { email: clash.email, password: reclaimed })).status, 200, "a sign-in from before chow is not chow's to delete");

// A deleted account leaves nothing waiting to be sent: Fay asks to join Bo's group by its invite (a notice for Bo),
// Bo declines (a notice for Fay), and Fay deletes the account before the sender next runs.
const health = async () => (await (await fetch(appUrl("/api/health"), { headers: { Connection: "close" } })).json());
const fay = { email: `fay-${tag}@example.test`, password: "Fay's password " + tag };
const fayIn = await auth("firebase", { idToken: (await signUp(fay.email, fay.password)).idToken, made: true });
await household(fayIn.cookie, "Fay");
const quiet = (await health()).notices.unsent;
assert.equal((await chow(fayIn.cookie, "group.request", { groupId: boGroup.id, inviteCode: boGroup.inviteCode, message: "Hi", joiningRole: "cook" })).status, 200);
assert.equal((await chow(boIn.cookie, "request.decline", { groupId: boGroup.id, userId: (await state(fayIn.cookie)).user.id })).status, 200);
assert.equal((await health()).notices.unsent, quiet + 2, "one waiting for Bo, one for Fay");
assert.equal((await del(fayIn.cookie, { idToken: (await signIn(fay.email, fay.password)).idToken })).status, 200);
const afterFay = await health();
assert.deepEqual({ ok: afterFay.ok, unsent: afterFay.notices.unsent }, { ok: true, unsent: quiet + 1 }, "Fay's went with the account; Bo's still waits its turn");
assert.equal((await send()).status, 200);
assert.equal((await health()).notices.unsent, 0, "and is sent, with whatever else was waiting");
assert.deepEqual(await sentTo(fay.email), [], "nothing was ever sent to the deleted account");

// --- One address failing over and over uses up its own allowance, never anyone else's. ---
const noisy = { "CF-Connecting-IP": "203.0.113.77" };
let limited = 0;
for (let i = 0; i < 130; i++) {
  const r = await auth("login", { email: `guess-${i}-${tag}@example.test`, password: "wrong" }, "", noisy);
  if (r.status === 429) limited++; else assert.equal(r.status, 401);
}
assert.equal(limited, 30, "the hundred-and-first failure from one address is refused, and so is every one after");
assert.equal((await auth("firebase", { idToken: (await signIn(bo.email, bo.password)).idToken })).status, 200, "everyone else signs in as ever");
assert.equal((await auth("login", { email: `quiet-${tag}@example.test`, password: "wrong" })).status, 401, "and is told when a password is wrong, not to wait");

console.log("Firebase sign-in passed: sign-up with nothing waiting for a confirmed email, forged and stale tokens refused, the stand-in believed over loopback only, a new password and a new email followed, accounts from before moved across four ways (never on an unproven address), chow's own email sent with a stop link that takes a press, deletion, and limits that stay with the address that earned them.");
