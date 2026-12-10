// A VAPID key pair of this deployment's own, for notifications on people's devices (Web Push, see app/lib/web-push.ts):
//   npm run push:keys
// prints the two lines to put in the env file (deploy/chow.env.example), beside VAPID_SUBJECT. The public key is the
// uncompressed P-256 point browsers subscribe with, the private key its 32-byte scalar, both base64url. Keep the
// private one as secret as KEY_SECRET; a new pair turns notifications off on every device until it next opens chow.
import { pathToFileURL } from "node:url";

/** A fresh pair, as the Worker reads it from VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY. */
export async function vapidKeys() {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", keys.publicKey)).toString("base64url");
  const { d } = await crypto.subtle.exportKey("jwk", keys.privateKey);
  return { publicKey, privateKey: d };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { publicKey, privateKey } = await vapidKeys();
  console.log(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}`);
}
