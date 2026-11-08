/**
 * An unexpected failure on the server, logged as one line of JSON with what was being done, and given a short
 * reference that the person sees in the error text, so a report of "it failed, ref 3f9a1c2b" finds the log line:
 * `{"level":"error","where":"api/chow","ref":"3f9a1c2b","action":"meal.save","name":"TypeError","message":…,"stack":…}`.
 * Only the server ever sees the message and stack; the person gets the route's own friendly copy plus the reference.
 */
export function reportFailure(where: string, error: unknown, context: Record<string, unknown> = {}): string {
  const ref = crypto.randomUUID().slice(0, 8);
  const e = error instanceof Error ? error : null;
  console.error(JSON.stringify({
    level: "error", where, ref, ...context,
    name: e?.name ?? typeof error, message: e?.message ?? String(error),
    stack: e?.stack?.split("\n").slice(0, 8).join("\n"),
    cause: e?.cause instanceof Error ? `${e.cause.name}: ${e.cause.message}` : undefined,
  }));
  return ref;
}

/** The friendly sentence with its reference, for the person to quote: "… (ref 3f9a1c2b)". */
export const withRef = (sentence: string, ref: string) => `${sentence.replace(/\.$/, "")} (ref ${ref}).`;
