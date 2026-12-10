// A stand-in for Firebase Authentication, for tests on this machine: the part of the Identity Toolkit REST API that
// chow's server (app/lib/firebase-auth.ts) and Firebase's own browser SDK use for email-and-password accounts, at the
// addresses the Firebase Auth emulator serves them from, with tokens the way the emulator makes them (unsigned,
// `alg: "none"`). Users live in memory and go when it stops. Nothing here is Firebase's code and nothing here is
// believed outside a test (see firebaseSettings: the emulator's address counts only over loopback).
//
// Beside Firebase's own endpoints, what a test needs to play the person at their inbox:
//   POST /__test/open-confirmation { email }     open the confirm-your-email link
//   POST /__test/open-reset { email, password }  open the reset link and choose a new password
//   POST /__test/open-email-change { email }     open the link a change of email sent to the new address
//   GET  /__test/mail?email=…                    the mail Firebase would have sent to that address
//
// It also stands in for the mail provider (RESEND_URL=<origin>/__resend/emails), keeping what chow itself sends:
//   GET  /__test/sent?to=…                       chow's own emails to that address, as posted to the provider
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

export function startFirebaseStub({ projectId = "chow-test", port = 0 } = {}) {
  /** localId → { localId, email, password, emailVerified, validSince, createdAt, disabled } */
  const users = new Map();
  /** What would have been emailed: { to, type, at, newEmail? } */
  const mail = [];
  /** chow's own emails, as it posted them to the mail provider: { to, subject, text, headers } */
  const sent = [];
  const byEmail = (email) => [...users.values()].find((u) => u.email === String(email ?? "").trim().toLowerCase());
  const seconds = () => Math.floor(Date.now() / 1000);

  function idToken(user) {
    // Never issued "before" the user's sign-ins were last revoked, even within the same second.
    const iat = Math.max(seconds(), user.validSince);
    return `${b64({ alg: "none", typ: "JWT" })}.${b64({
      iss: `https://securetoken.google.com/${projectId}`, aud: projectId, auth_time: iat, user_id: user.localId, sub: user.localId,
      iat, exp: iat + 3600, email: user.email, email_verified: user.emailVerified,
      firebase: { identities: { email: [user.email] }, sign_in_provider: "password" },
    })}.`;
  }
  const refreshToken = (user) => `rt.${user.localId}.${user.validSince}`;
  const session = (user) => ({ idToken: idToken(user), refreshToken: refreshToken(user), expiresIn: "3600", localId: user.localId, email: user.email });
  /** Ends every sign-in made so far, as a new password does. Strictly later than the last time, so chow can tell. */
  const revoke = (user) => { user.validSince = Math.max(seconds(), user.validSince + 1); };

  class Refused extends Error { constructor(code, status = 400) { super(code); this.status = status; } }
  /** The user a token is for, if Firebase would still honour it. */
  function holder(token) {
    let claims;
    try {
      const [head, body, signature] = String(token ?? "").split(".");
      if (signature !== "" || JSON.parse(Buffer.from(head, "base64url").toString()).alg !== "none") throw new Error("not ours");
      claims = JSON.parse(Buffer.from(body, "base64url").toString());
    } catch { throw new Refused("INVALID_ID_TOKEN"); }
    const user = users.get(claims.sub);
    if (!user) throw new Refused("USER_NOT_FOUND");
    if (user.disabled) throw new Refused("USER_DISABLED");
    if (claims.aud !== projectId || claims.exp <= seconds()) throw new Refused("INVALID_ID_TOKEN");
    if (claims.iat < user.validSince) throw new Refused("TOKEN_EXPIRED");
    return user;
  }
  const record = (user) => ({
    localId: user.localId, email: user.email, emailVerified: user.emailVerified, validSince: String(user.validSince),
    passwordUpdatedAt: user.validSince * 1000, createdAt: String(user.createdAt), lastLoginAt: String(Date.now()),
    providerUserInfo: [{ providerId: "password", federatedId: user.email, email: user.email, rawId: user.email }],
  });

  const actions = {
    signUp({ email, password }) {
      email = String(email ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new Refused("INVALID_EMAIL");
      if (typeof password !== "string" || password.length < 6) throw new Refused("WEAK_PASSWORD : Password should be at least 6 characters");
      if (byEmail(email)) throw new Refused("EMAIL_EXISTS");
      const user = { localId: randomBytes(14).toString("base64url"), email, password, emailVerified: false, validSince: seconds(), createdAt: Date.now(), disabled: false };
      users.set(user.localId, user);
      return { kind: "identitytoolkit#SignupNewUserResponse", ...session(user) };
    },
    signInWithPassword({ email, password }) {
      const user = byEmail(email);
      if (!user) throw new Refused("EMAIL_NOT_FOUND");
      if (user.disabled) throw new Refused("USER_DISABLED");
      if (user.password !== password) throw new Refused("INVALID_PASSWORD");
      return { kind: "identitytoolkit#VerifyPasswordResponse", registered: true, ...session(user) };
    },
    lookup({ idToken: token }) {
      return { kind: "identitytoolkit#GetAccountInfoResponse", users: [record(holder(token))] };
    },
    sendOobCode({ requestType, idToken: token, email, newEmail }) {
      if (requestType === "VERIFY_EMAIL") { const user = holder(token); mail.push({ to: user.email, type: "confirm", at: Date.now() }); return { email: user.email }; }
      if (requestType === "PASSWORD_RESET") {
        const user = byEmail(email);
        if (!user) throw new Refused("EMAIL_NOT_FOUND");
        mail.push({ to: user.email, type: "reset", at: Date.now() });
        return { email: user.email };
      }
      if (requestType === "VERIFY_AND_CHANGE_EMAIL") {
        const user = holder(token);
        const next = String(newEmail ?? "").trim().toLowerCase();
        if (byEmail(next)) throw new Refused("EMAIL_EXISTS");
        mail.push({ to: next, type: "email-change", from: user.email, at: Date.now() });
        return { email: user.email };
      }
      throw new Refused("INVALID_REQ_TYPE");
    },
    update({ idToken: token, password }) {
      const user = holder(token);
      if (password !== undefined) {
        if (typeof password !== "string" || password.length < 6) throw new Refused("WEAK_PASSWORD : Password should be at least 6 characters");
        user.password = password;
        revoke(user);
      }
      return { kind: "identitytoolkit#SetAccountInfoResponse", ...record(user), ...session(user) };
    },
    delete({ idToken: token }) {
      users.delete(holder(token).localId);
      return { kind: "identitytoolkit#DeleteAccountResponse" };
    },
  };

  const inbox = {
    "open-confirmation"({ email }) {
      const user = byEmail(email);
      if (!user) throw new Refused("EMAIL_NOT_FOUND", 404);
      user.emailVerified = true;
      return { ok: true };
    },
    "open-reset"({ email, password }) {
      const user = byEmail(email);
      if (!user) throw new Refused("EMAIL_NOT_FOUND", 404);
      // A reset by emailed link sets the password, proves the address, and ends every older sign-in.
      user.password = password;
      user.emailVerified = true;
      revoke(user);
      return { ok: true };
    },
    "open-email-change"({ email }) {
      const sent = mail.findLast((m) => m.type === "email-change" && m.to === String(email ?? "").trim().toLowerCase());
      const user = sent && byEmail(sent.from);
      if (!user) throw new Refused("INVALID_OOB_CODE", 404);
      user.email = sent.to;
      user.emailVerified = true;
      revoke(user);
      return { ok: true };
    },
  };

  const server = createServer(async (req, res) => {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    const answer = (status, body) => { res.writeHead(status, { ...cors, "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return; }
    const url = new URL(req.url, "http://stub");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    try {
      const toolkit = /^\/identitytoolkit\.googleapis\.com\/v1\/accounts:([A-Za-z]+)$/.exec(url.pathname);
      if (toolkit && req.method === "POST") {
        const action = actions[toolkit[1]];
        if (!action) throw new Refused("OPERATION_NOT_ALLOWED");
        return answer(200, action(raw ? JSON.parse(raw) : {}));
      }
      if (url.pathname === "/securetoken.googleapis.com/v1/token" && req.method === "POST") {
        // The SDK swaps a refresh token for a new ID token, form-encoded.
        const given = new URLSearchParams(raw).get("refresh_token") ?? "";
        const [, localId, since] = /^rt\.([^.]+)\.(\d+)$/.exec(given) ?? [];
        const user = users.get(localId);
        if (!user || Number(since) !== user.validSince) throw new Refused("TOKEN_EXPIRED");
        return answer(200, { id_token: idToken(user), access_token: idToken(user), refresh_token: refreshToken(user), expires_in: "3600", token_type: "Bearer", user_id: user.localId, project_id: projectId });
      }
      if (url.pathname === "/__resend/emails" && req.method === "POST") {
        const message = JSON.parse(raw);
        for (const to of message.to ?? []) sent.push({ to: String(to).toLowerCase(), subject: message.subject, text: message.text, headers: message.headers ?? {}, from: message.from, key: req.headers.authorization ?? "" });
        return answer(200, { id: randomBytes(8).toString("hex") });
      }
      const test = /^\/__test\/([a-z-]+)$/.exec(url.pathname);
      if (test && test[1] === "sent" && req.method === "GET") return answer(200, { sent: sent.filter((m) => m.to === (url.searchParams.get("to") ?? "").toLowerCase()) });
      if (test && test[1] === "mail" && req.method === "GET") return answer(200, { mail: mail.filter((m) => m.to === (url.searchParams.get("email") ?? "").toLowerCase()) });
      if (test && inbox[test[1]] && req.method === "POST") return answer(200, inbox[test[1]](raw ? JSON.parse(raw) : {}));
      return answer(404, { error: { code: 404, message: "NOT_FOUND" } });
    } catch (error) {
      if (error instanceof Refused) return answer(error.status, { error: { code: error.status, message: error.message, errors: [{ message: error.message, domain: "global", reason: "invalid" }] } });
      return answer(500, { error: { code: 500, message: String(error?.message ?? error) } });
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const origin = `http://127.0.0.1:${server.address().port}`;
      resolve({ origin, projectId, users, mail, sent, close: () => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); }) });
    });
  });
}

// Run directly: a stub to point a test server at, until stopped.
if (import.meta.url === `file://${process.argv[1]}`) {
  const stub = await startFirebaseStub({ port: Number(process.env.FIREBASE_STUB_PORT || 9099), projectId: process.env.FIREBASE_PROJECT_ID || "chow-test" });
  console.log(`Firebase stand-in at ${stub.origin} for project ${stub.projectId}`);
}
