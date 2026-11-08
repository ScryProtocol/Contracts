// The hosting platform's identity headers, `oai-authenticated-user-*`, are set by the ChatGPT Sites dispatch layer on
// requests it has signed in (see app/chatgpt-auth.ts). Self-hosted behind nginx, nothing sets them, so whatever
// arrives was written by the visitor, who could otherwise name any legacy account as their own. The Worker drops them
// at its door (build/sites-worker.ts) unless the deployment declares its edge trustworthy with TRUST_PLATFORM_HEADERS=1.
// The dev server's middleware strips a visitor's and sets its own (build/sites-vite-plugin.ts), so dev keeps them.

const PREFIX = "oai-authenticated-user-";

export const isPlatformHeader = (name: string) => name.toLowerCase().startsWith(PREFIX);

/** Whether this deployment may believe the platform's identity headers: only where its own edge sets them. */
export const trustsPlatformHeaders = (env: { TRUST_PLATFORM_HEADERS?: string }) => env.TRUST_PLATFORM_HEADERS === "1";

/** `request` without any platform identity header, body and all; the same request when it carries none. */
export function withoutPlatformHeaders(request: Request): Request {
  const names = [...request.headers.keys()].filter(isPlatformHeader);
  if (!names.length) return request;
  const headers = new Headers(request.headers);
  for (const name of names) headers.delete(name);
  return new Request(request, { headers });
}
