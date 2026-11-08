import test from "node:test";
import assert from "node:assert/strict";
import { DRAIN_CAP, drainBody, readBody } from "../app/lib/request-body.ts";
import { reportFailure, withRef } from "../app/lib/report.ts";

const tooLarge = () => Object.assign(new Error("too large"), { status: 413 });
/** A body streamed in `chunks`, without a declared length, that notes how far it was read. */
function streamed(chunks, seen = { pulled: 0, cancelled: false }) {
  let i = 0;
  const body = new ReadableStream({
    pull(c) { if (i < chunks.length) { seen.pulled++; c.enqueue(new TextEncoder().encode(chunks[i++])); } else c.close(); },
    cancel() { seen.cancelled = true; },
  });
  return { request: new Request("https://chow.test/api/chow", { method: "POST", duplex: "half", body }), seen };
}

test("a body is read whole as text, and no body at all is null", async () => {
  assert.equal(await readBody(new Request("https://chow.test/x", { method: "POST", body: "héllo" }), 100, tooLarge), "héllo");
  assert.equal(await readBody(new Request("https://chow.test/x", { method: "POST" }), 100, tooLarge), null);
  assert.equal(await readBody(new Request("https://chow.test/x"), 100, tooLarge), null);
  // Split across chunks, a multi-byte character still decodes as one.
  const { request } = streamed(["hé".slice(0, 1), "éllo"]);
  assert.equal(await readBody(request, 100, tooLarge), "héllo");
});

test("over the limit it's refused with the caller's error, after the rest was read and dropped rather than cancelled", async () => {
  const { request, seen } = streamed(["x".repeat(60), "y".repeat(60), "z".repeat(60)]);
  await assert.rejects(readBody(request, 100, tooLarge), (e) => e.status === 413);
  assert.equal(seen.pulled, 3, "the whole body was drained");
  assert.equal(seen.cancelled, false, "the stream was never cancelled, so the connection under it stays usable");
  // A declared length over the limit is refused the same way.
  const declared = new Request("https://chow.test/x", { method: "POST", body: "x".repeat(200), headers: { "Content-Length": "200" } });
  await assert.rejects(readBody(declared, 100, tooLarge), (e) => e.status === 413);
});

test("draining gives up past DRAIN_CAP so an endless sender can't hold the request open", async () => {
  let pulled = 0;
  const endless = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(500_000)); } });
  const request = new Request("https://chow.test/x", { method: "POST", duplex: "half", body: endless });
  await assert.rejects(readBody(request, 100, tooLarge), (e) => e.status === 413);
  // One chunk over the limit starts the drain, five more pass DRAIN_CAP, and the stream keeps one pulled ahead.
  assert.ok(pulled <= Math.ceil(DRAIN_CAP / 500_000) + 3, `stopped after ${pulled} chunks`);
});

test("a failure is logged as one JSON line with a reference the person can quote", () => {
  const lines = [];
  const original = console.error;
  console.error = (line) => lines.push(line);
  try {
    const ref = reportFailure("api/chow", new TypeError("boom"), { action: "meal.save" });
    assert.match(ref, /^[0-9a-f]{8}$/);
    const logged = JSON.parse(lines[0]);
    assert.equal(logged.level, "error");
    assert.equal(logged.where, "api/chow");
    assert.equal(logged.ref, ref);
    assert.equal(logged.action, "meal.save");
    assert.equal(logged.name, "TypeError");
    assert.equal(logged.message, "boom");
    assert.match(logged.stack, /TypeError: boom/);
    assert.equal(withRef("Chow couldn't save that. Please try again.", ref), `Chow couldn't save that. Please try again (ref ${ref}).`);
    // Something thrown that isn't an Error still logs usefully.
    reportFailure("api/auth", "a string");
    assert.equal(JSON.parse(lines[1]).message, "a string");
  } finally { console.error = original; }
});

test("the Worker's door drains a body a route never read, and leaves one that was read or is being read alone", async () => {
  const untouched = streamed(["a".repeat(10), "b".repeat(10)]);
  await drainBody(untouched.request);
  assert.equal(untouched.seen.pulled, 2);
  assert.equal(untouched.request.bodyUsed, true);
  const read = new Request("https://chow.test/x", { method: "POST", body: "done" });
  await read.text();
  await drainBody(read); // nothing to do, nothing thrown
  const held = streamed(["c".repeat(10), "d".repeat(10)]);
  held.request.body.getReader(); // a route still holds it
  await drainBody(held.request);
  assert.equal(held.seen.pulled, 1, "only the stream's own pull ahead; drainBody didn't read it");
  await drainBody(new Request("https://chow.test/x")); // no body at all
});
