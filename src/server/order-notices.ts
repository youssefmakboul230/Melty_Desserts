import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

type Db = SupabaseClient;
export type NoticeResult = { sent: number; retry: number };
type Note = { id: string; order_id: string | null; status: string; attempts: number; next_attempt_at: string | null; claimed_at: string | null };
/** `deliver` returns null when it worked, or a short error code without personal data. */
export type NoticeKind = { key: string; since: number; deliver: (orderId: string, noteId: string) => Promise<string | null> };

const LEASE_MS = 5 * 60_000;              // a send that crashed is taken over after this long
const RETRY_MINUTES = [1, 5, 15, 60];     // then every hour until the order leaves the window

/**
 * Tells the owner about every order since `kind.since` that was not announced yet, and retries failures. Safe to run from several places at once.
 * Rows live in the existing `notifications` table: internal channel, one row per order and kind (dedupe_key is unique), so nothing is sent twice.
 */
export async function processOrderNotices(db: Db, kind: NoticeKind, limit: number, now: number): Promise<NoticeResult> {
  const out: NoticeResult = { sent: 0, retry: 0 };
  const since = new Date(kind.since).toISOString();
  const [orders, notes] = await Promise.all([
    db.from("orders").select("id").gte("created_at", since).order("created_at", { ascending: false }).limit(1000),
    db.from("notifications").select("id, order_id, status, attempts, next_attempt_at, claimed_at").eq("template_key", kind.key).gte("created_at", since).order("created_at", { ascending: false }).limit(1000),
  ]);
  if (orders.error || notes.error) throw new Error(`${kind.key}: ${(orders.error ?? notes.error)!.message}`);
  const known = new Map(((notes.data ?? []) as Note[]).map((n) => [n.order_id, n]));
  const due = ((orders.data ?? []) as { id: string }[]).filter(({ id }) => {
    const n = known.get(id);
    if (!n) return true;
    if (n.status === "FAILED") return !n.next_attempt_at || Date.parse(n.next_attempt_at) <= now;
    return n.status === "SENDING" && (!n.claimed_at || Date.parse(n.claimed_at) < now - LEASE_MS);
  });
  // Orders never tried go first, oldest first, so a few failing ones cannot hold back new ones.
  due.reverse().sort((a, b) => Number(known.has(a.id)) - Number(known.has(b.id)));

  for (const { id } of due.slice(0, limit)) {
    const note = await claim(db, kind.key, id, known.get(id), now);
    if (!note) continue;                                   // another run has it
    const error = await kind.deliver(id, note.id);
    if (error) {
      out.retry++;
      console.error(`${kind.key} failed`, error);
      const wait = RETRY_MINUTES[Math.min(note.attempts, RETRY_MINUTES.length) - 1];
      await db.from("notifications").update({ status: "FAILED", last_error: error, claimed_at: null, next_attempt_at: new Date(now + wait * 60_000).toISOString() }).eq("id", note.id);
    } else {
      out.sent++;
      await db.from("notifications").update({ status: "SENT", last_error: null, claimed_at: null, next_attempt_at: null, sent_at: new Date(now).toISOString() }).eq("id", note.id);
    }
  }
  return out;
}

/** First try: insert the row (the unique key lets one run win). Retry: update it only if nobody else counted an attempt since we read it. */
async function claim(db: Db, key: string, orderId: string, seen: Note | undefined, now: number): Promise<{ id: string; attempts: number } | null> {
  const claimed_at = new Date(now).toISOString();
  const q = seen
    ? db.from("notifications").update({ status: "SENDING", claimed_at, attempts: seen.attempts + 1 }).eq("id", seen.id).eq("attempts", seen.attempts)
    : db.from("notifications").insert({ order_id: orderId, channel: "WEBSITE", template_key: key, locale: "ar", status: "SENDING", claimed_at, attempts: 1, dedupe_key: `${orderId}:${key}` });
  const { data, error } = await q.select("id, attempts").maybeSingle();
  if (error && error.code !== "23505") throw new Error(`${key}: ${error.message}`);
  return data as { id: string; attempts: number } | null;
}
