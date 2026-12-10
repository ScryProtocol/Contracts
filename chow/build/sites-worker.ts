import handler from "vinext/server/fetch-handler";
import { trustsPlatformHeaders, withoutPlatformHeaders } from "../app/lib/platform-headers";
import { drainBody } from "../app/lib/request-body";
import { sendPending } from "../app/lib/notify";
import { reportFailure } from "../app/lib/report";
import { firebaseConnect, withSecurityHeaders } from "../app/lib/security-headers";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

export default {
  async fetch(incoming: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    // The platform's identity headers are only believed from an edge that sets them itself: the dev middleware, which
    // strips a visitor's first (sites-vite-plugin.ts), or a hosting layer declared with TRUST_PLATFORM_HEADERS=1.
    // Self-hosted behind nginx, whatever arrives was written by the visitor, so it goes (app/lib/platform-headers.ts).
    const request = import.meta.env.DEV || trustsPlatformHeaders(env) ? incoming : withoutPlatformHeaders(incoming);
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    // A route that answers before reading the body (415 for the wrong content type, 403 for the wrong origin, …) leaves
    // it on the connection, and wrangler's dev proxy then fails the next request on it with "Your worker restarted
    // mid-request". The framework takes the body over as it routes, so the door keeps its own side of it (a clone tees
    // the stream) and reads and drops whatever is left before the answer goes out (see drainBody): after a route read
    // it all, that side is already in memory and costs nothing.
    const spare = request.body ? request.clone() : null;
    const response = await runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
    if (spare) await drainBody(spare);
    // The dev server's pages need what a strict policy forbids (hot reload's socket and eval); the built Worker's don't.
    if (import.meta.env.DEV) return response;
    const firebase = env.FIREBASE_API_KEY && env.FIREBASE_PROJECT_ID;
    return withSecurityHeaders(response, { connect: firebase ? firebaseConnect(env.FIREBASE_AUTH_EMULATOR) : [] });
  },
  /** The cron trigger (see triggers in vite.config.ts): email and push whatever notices are waiting (see app/lib/notify.ts). */
  async scheduled(_event: ScheduledController, env: Cloudflare.Env, ctx: ExecutionContext) {
    ctx.waitUntil(sendPending(env.APP_ORIGIN || "").then(
      (report) => {
        const pushed = report.push.sent + report.push.failed + report.push.gone + report.push.dropped;
        if (report.sent + report.logged + report.failed + report.dropped + pushed) console.log(JSON.stringify({ level: "info", where: "notify", ...report }));
      },
      (error: unknown) => { reportFailure("notify", error, { trigger: "cron" }); },
    ));
  },
};
