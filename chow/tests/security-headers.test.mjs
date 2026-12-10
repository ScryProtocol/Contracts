import test from "node:test";
import assert from "node:assert/strict";
import { contentSecurityPolicy, firebaseConnect, withSecurityHeaders } from "../app/lib/security-headers.ts";

// The headers every answer from the Worker carries (app/lib/security-headers.ts), and the page's own policy.

const directives = (policy) => Object.fromEntries(policy.split("; ").map((d) => { const [name, ...values] = d.split(" "); return [name, values]; }));

test("the policy keeps everything the site's own: the notification worker and the manifest included", () => {
  const p = directives(contentSecurityPolicy());
  assert.deepEqual(p["worker-src"], ["'self'"], "public/sw.js is the site's own script, and nothing else may be a worker");
  assert.deepEqual(p["manifest-src"], ["'self'"]);
  assert.deepEqual(p["connect-src"], ["'self'"], "the page never talks to a push service itself: the browser does");
  assert.deepEqual(p["frame-ancestors"], ["'none'"]);
  assert.deepEqual(p["object-src"], ["'none'"]);
  assert.deepEqual(directives(contentSecurityPolicy(firebaseConnect()))["connect-src"], ["'self'", "https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com"]);
});

test("pages get the policy; a script like the service worker keeps its type and gets the rest", () => {
  const page = withSecurityHeaders(new Response("<!doctype html>", { headers: { "Content-Type": "text/html; charset=utf-8" } }));
  assert.match(page.headers.get("Content-Security-Policy") ?? "", /worker-src 'self'/);
  const script = withSecurityHeaders(new Response("self.addEventListener('push', () => {});", { headers: { "Content-Type": "text/javascript" } }));
  assert.equal(script.headers.get("Content-Type"), "text/javascript");
  assert.equal(script.headers.get("Content-Security-Policy"), null);
  assert.equal(script.headers.get("X-Content-Type-Options"), "nosniff");
  assert.doesNotMatch(script.headers.get("Permissions-Policy") ?? "", /notifications|push/, "notifications are not a policy-controlled feature");
});
