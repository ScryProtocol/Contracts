declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    /** Server-only key for recipe planning with Claude. Set as a secret; never committed or sent to the browser. */
    ANTHROPIC_API_KEY?: string;
    /** "1" only where the hosting platform itself sets the oai-authenticated-user-* headers; see app/lib/platform-headers.ts. */
    TRUST_PLATFORM_HEADERS?: string;
    /** A way to reach whoever runs this deployment, for Nominatim's usage policy; see app/api/areas/route.ts. */
    NOMINATIM_CONTACT?: string;
  }
}
