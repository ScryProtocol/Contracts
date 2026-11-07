declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    /** Server-only key for recipe planning with Claude. Set as a secret; never committed or sent to the browser. */
    ANTHROPIC_API_KEY?: string;
  }
}
