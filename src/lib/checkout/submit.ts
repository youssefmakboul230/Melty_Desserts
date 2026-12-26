/** Keeps an order from hanging or being created twice when the connection or the server hiccups. */

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Runs `send` up to `delays.length + 1` times. A thrown error, a call that never answers, and any result `again` accepts are tried again.
 * Only for calls that are safe to repeat: placing an order is, because the same key always returns the same order.
 */
export async function sendWithRetry<T>(send: () => Promise<T>, opts: { again?: (r: T) => boolean; delays?: number[]; timeoutMs?: number; pause?: (ms: number) => Promise<void> } = {}): Promise<T | null> {
  const { again = () => false, delays = [1000, 3000], timeoutMs = 25_000, pause = wait } = opts;
  let last: T | null = null;
  for (let i = 0; i <= delays.length; i++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      last = await Promise.race([send(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("timeout")), timeoutMs); })]);
      if (!again(last)) return last;
    } catch { /* lost connection, a busy server, or no answer in time */ } finally { clearTimeout(timer); }
    if (i < delays.length) await pause(delays[i] + Math.random() * 500);       // spread out, so a crowd does not come back in one wave
  }
  return last;
}

/** Short fingerprint (cyrb53): only to notice that the order changed, not a security measure. */
function fingerprint(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const KEY = "melty.checkout.key";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * The order key for this exact order. It survives a page refresh, so "I refreshed and pressed again" returns the first order instead of
 * making a second one. A different order (other items, address, phone...) gets a new key.
 */
export function orderKey(details: unknown, store: Store | null, fresh: () => string = () => crypto.randomUUID(), now = Date.now()): string {
  const sig = fingerprint(JSON.stringify(details));      // the saved value must not hold a name, phone or address
  try {
    const saved = JSON.parse(store?.getItem(KEY) ?? "null") as { sig?: string; key?: string; at?: number } | null;
    if (saved?.sig === sig && saved.key && now - (saved.at ?? 0) < 60 * 60 * 1000) return saved.key;
  } catch { /* unreadable: make a new one */ }
  const key = fresh();
  try { store?.setItem(KEY, JSON.stringify({ sig, key, at: now })); } catch { /* storage blocked: the key still protects this press */ }
  return key;
}
export const forgetOrderKey = (store: Store | null): void => { try { store?.removeItem(KEY); } catch { /* ignore */ } };
