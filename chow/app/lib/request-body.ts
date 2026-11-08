/** How much of a body past its limit is read and dropped before giving up on the connection: see readBody. */
export const DRAIN_CAP = 2_000_000;

/**
 * A request's body as text: read as a stream and cut off once it passes `max` bytes, so a large body is never held
 * whole, whether or not it declared a length. `null` when the request has no body at all. Over the limit, `tooLarge()`
 * is thrown once the rest has been read and dropped (up to DRAIN_CAP more): cancelling an unread body drops the
 * connection under it, and wrangler's dev proxy then answers the next request on it with "Your worker restarted
 * mid-request" (tests/recipes-integration.mjs sends an oversized recipe and expects the next request to work).
 */
export async function readBody(request: Request, max: number, tooLarge: () => Error): Promise<string | null> {
  const body = request.body;
  if (!body) return null;
  const reader = body.getReader();
  if (Number(request.headers.get("Content-Length") ?? 0) > max) {
    await drain(reader);
    throw tooLarge();
  }
  const decoder = new TextDecoder();
  let size = 0, text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await drain(reader);
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * Reads and drops whatever of `request`'s body nothing has read yet, so the connection under it ends cleanly. For the
 * Worker's door (build/sites-worker.ts), which keeps a clone of each request with a body and drains it after the
 * route answered: with nothing read (415 for the wrong content type, 403 for the wrong origin, …) that reads the body
 * off the wire; after a route read it all, the clone's side is already in memory and this just lets it go. A body
 * already read, or one a reader still holds, is left alone.
 */
export async function drainBody(request: { body: ReadableStream<Uint8Array> | null; bodyUsed: boolean }): Promise<void> {
  const body = request.body;
  if (!body || request.bodyUsed || body.locked) return;
  await drain(body.getReader());
}

/** Reads and drops the rest of a body, up to DRAIN_CAP bytes; a sender still going past that is left to the runtime. */
async function drain(reader: ReadableStreamDefaultReader<Uint8Array>) {
  let dropped = 0;
  try {
    while (dropped <= DRAIN_CAP) {
      const { value, done } = await reader.read();
      if (done) return;
      dropped += value.byteLength;
    }
  } catch { /* the sender went away; nothing left to read */ }
}
