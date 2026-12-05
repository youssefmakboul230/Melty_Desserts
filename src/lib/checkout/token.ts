/**
 * Guest order links. The token is an HMAC of the order number under a key derived from the server's secret, so a customer can only
 * open their own order page, and the same link can be rebuilt on a retry. Only Web Crypto is used (works in Node and Cloudflare Workers).
 */
const enc = new TextEncoder();
const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
const toBase64Url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hmacKey(secret: string) {
  const material = await crypto.subtle.digest("SHA-256", enc.encode(`melty-order-token:${secret}`));
  return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

export async function makeOrderToken(orderNumber: string, secret: string): Promise<string> {
  return toBase64Url(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(orderNumber)));
}

export async function hashToken(token: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(token)));
}

/** Constant-time comparison (no early exit on the first different character). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyOrderToken(orderNumber: string, token: string, secret: string): Promise<boolean> {
  if (!token || token.length > 128) return false;
  return safeEqual(await makeOrderToken(orderNumber, secret), token);
}

export const ORDER_NUMBER_RE = /^MD-\d{3,12}$/;
