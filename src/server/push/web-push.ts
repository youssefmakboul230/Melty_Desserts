import "server-only";
import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import type { PushSubscriptionData } from "@/lib/push/subscription";

/** Web Push without a library: message encryption (RFC 8291, aes128gcm) and the sender's signature (RFC 8292, VAPID). */
export type VapidKeys = { publicKey: string; privateJwk: JsonWebKey };
const b64 = (b: Buffer) => b.toString("base64url");
const derive = (secret: Buffer, salt: Buffer, info: Buffer | string, bytes: number) => Buffer.from(hkdfSync("sha256", secret, salt, info, bytes));

const cache = new Map<string, VapidKeys>();
/**
 * The key pair that identifies our server to the push services. It is derived from the server secret, so nobody has to create or store another one.
 * If that secret is ever replaced, devices made with the old key stop working until the admin home is opened on them once (push-card.tsx renews them).
 */
export function vapidKeys(secret: string): VapidKeys {
  const known = cache.get(secret);
  if (known) return known;
  const d = derive(Buffer.from(secret), Buffer.alloc(0), "melty web push vapid v1", 32);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(d);
  const pub = ecdh.getPublicKey();
  const keys = { publicKey: b64(pub), privateJwk: { kty: "EC", crv: "P-256", d: b64(d), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } };
  cache.set(secret, keys);
  return keys;
}

/** `fixed` exists for the RFC's own example in the tests; real messages use a new key and salt every time. */
export function encrypt(sub: PushSubscriptionData, text: string, fixed?: { privateKey: Buffer; salt: Buffer }): Buffer {
  const theirs = Buffer.from(sub.keys.p256dh, "base64url");
  const ecdh = createECDH("prime256v1");
  if (fixed) ecdh.setPrivateKey(fixed.privateKey); else ecdh.generateKeys();
  const ours = ecdh.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);
  const ikm = derive(ecdh.computeSecret(theirs), Buffer.from(sub.keys.auth, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, ours]), 32);
  const cipher = createCipheriv("aes-128-gcm", derive(ikm, salt, "Content-Encoding: aes128gcm\0", 16), derive(ikm, salt, "Content-Encoding: nonce\0", 12));
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const head = Buffer.alloc(5);
  head.writeUInt32BE(4096, 0);
  head[4] = ours.length;
  return Buffer.concat([salt, head, ours, sealed]);
}

export async function vapidHeader(endpoint: string, keys: VapidKeys, subject: string, now = Date.now()): Promise<string> {
  const part = (o: object) => b64(Buffer.from(JSON.stringify(o)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  // Web Crypto, not node:crypto: Cloudflare's sign() refuses a key object together with the signature format we need.
  const key = await crypto.subtle.importKey("jwk", keys.privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(unsigned));
  return `vapid t=${unsigned}.${b64(Buffer.from(signature))}, k=${keys.publicKey}`;
}

/** "gone" = this device will never accept our messages again. Otherwise null (accepted) or a short error code. */
export async function sendPush(sub: PushSubscriptionData, message: object, keys: VapidKeys, subject: string): Promise<null | "gone" | string> {
  let request: RequestInit;
  try {
    request = {
      method: "POST", body: new Uint8Array(encrypt(sub, JSON.stringify(message))), redirect: "manual",
      // Kept for a day for a phone that is off; "high" wakes a sleeping one.
      headers: { authorization: await vapidHeader(sub.endpoint, keys, subject), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "86400", urgency: "high" },
    };
  } catch (e) {
    console.error("push message not built", (e as Error).message);
    return "crypto";
  }
  try {
    const r = await fetch(sub.endpoint, { ...request, signal: AbortSignal.timeout(8000) });
    await r.body?.cancel();
    if (r.ok) return null;
    return r.status === 404 || r.status === 410 ? "gone" : `http_${r.status}`;
  } catch {
    return "network";
  }
}
