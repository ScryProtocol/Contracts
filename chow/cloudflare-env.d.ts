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
    /** Resend's API key and the From address ("chow <chow@example.com>", a verified domain): with both set, notices go out as email; see app/lib/notify.ts. */
    RESEND_API_KEY?: string;
    NOTIFY_FROM?: string;
    /** Bearer secret for POST /api/notices, for a timer to run the sender where there is no cron trigger. */
    NOTIFY_SECRET?: string;
    /** Where the app is reached ("https://pogchamp.tv"), for the links in email; see app/lib/notify.ts. */
    APP_ORIGIN?: string;
  }
}
