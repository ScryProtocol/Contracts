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
    /** Tests only: a stand-in for Resend's API on this machine. Any other address is ignored (it would be handed the real key). */
    RESEND_URL?: string;
    /** Bearer secret for POST /api/notices, for a timer to run the sender where there is no cron trigger. */
    NOTIFY_SECRET?: string;
    /** Where the app is reached ("https://chow.eat"), for the links in email; see app/lib/notify.ts. Without it no email is sent. */
    APP_ORIGIN?: string;
    /**
     * A long random secret of the deployment's own, for the keys in links that work without signing in (calendar feed,
     * "stop these emails", password reset); see linkKey in app/lib/auth-crypto.ts. Changing it makes every such link new.
     */
    KEY_SECRET?: string;
    /**
     * Sign-in by Firebase Authentication: the project's web config (public by design, the browser gets it too). With
     * the first two set, Firebase keeps the passwords and sends the reset and change-of-email mail; see
     * app/lib/firebase-auth.ts. FIREBASE_AUTH_DOMAIN defaults to <project>.firebaseapp.com.
     */
    FIREBASE_API_KEY?: string;
    FIREBASE_PROJECT_ID?: string;
    FIREBASE_AUTH_DOMAIN?: string;
    FIREBASE_APP_ID?: string;
    /** Tests only: a stand-in for Firebase on this machine (http://127.0.0.1:<port>), believed only for loopback requests. */
    FIREBASE_AUTH_EMULATOR?: string;
    /**
     * Notifications on people's own devices (Web Push): this deployment's VAPID key pair (npm run push:keys), the
     * public key an uncompressed P-256 point and the private key its scalar, both base64url; see app/lib/web-push.ts.
     * Without all three, nobody is offered notifications. A new pair turns them off on every device until it next opens chow.
     */
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
    /** Who runs this deployment, as mailto: or https:, which the push services ask for in every VAPID signature. */
    VAPID_SUBJECT?: string;
    /**
     * chow+ and chow host, chow's own two subscriptions, through Stripe (see app/lib/plus.ts): the secret key, the
     * signing secret of the webhook endpoint that posts to /api/stripe, and the id of each one's monthly price, which
     * live in Stripe and nowhere here: chow+ (a person's own, for planning recipes with AI) and chow host (a group
     * owner's, for running paid spots). Without all four, nobody is offered either. chow never sees a card: paying is
     * on Stripe's own pages.
     */
    STRIPE_SECRET_KEY?: string;
    STRIPE_WEBHOOK_SECRET?: string;
    STRIPE_PLUS_PRICE_ID?: string;
    STRIPE_PLUS_PLUS_PRICE_ID?: string;
    /** Tests only: a stand-in for Stripe's API on this machine. Any other address is ignored (it would be handed the real key), and so is this one beside a live key. */
    STRIPE_URL?: string;
  }
}
