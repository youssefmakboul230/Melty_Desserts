/** A tiny in-memory stand-in for the parts of supabase-js our WhatsApp code uses, so the logic can be tested without a network or a database. */
import { randomUUID } from "node:crypto";
type Row = Record<string, unknown>;
type Res = { data: unknown; error: { code?: string; message: string } | null; count?: number | null };
const UNIQUE: Record<string, string[][]> = {
  whatsapp_conversations: [["wa_id"]], whatsapp_messages: [["wa_message_id"]], whatsapp_webhook_events: [["event_key"]], storage_file_records: [["bucket", "path"]], notifications: [["dedupe_key"]],
};
const DEFAULTS: Record<string, () => Row> = {
  whatsapp_conversations: () => ({ bot_paused: false, needs_human: false, last_inbound_at: null, display_name: null, customer_id: null }),
  whatsapp_messages: () => ({ automated: false, template_key: null, error: null, status: "RECEIVED", order_id: null, storage_path: null, storage_bucket: null }),
  notifications: () => ({ status: "PENDING", attempts: 0, last_error: null, next_attempt_at: null, claimed_at: null, sent_at: null, whatsapp_message_id: null }),
  whatsapp_webhook_events: () => ({ processed_at: null, error: null }),
};
export class FakeDb {
  tables: Record<string, Row[]> = {};
  files = new Map<string, Uint8Array>();
  failUpload = 0;                                    // number of uploads to fail before succeeding
  rpcHandlers: Record<string, (args: Row) => { data: unknown; error: { message: string } | null }> = {};
  rpcCalls: { name: string; args: Row }[] = [];
  rows(t: string) { return (this.tables[t] ??= []); }
  from(t: string) { return new Q(this, t); }
  async rpc(name: string, args: Row) { this.rpcCalls.push({ name, args }); const h = this.rpcHandlers[name]; return h ? h(args) : { data: null, error: { message: `no handler for ${name}` } }; }
  storage = { from: (bucket: string) => ({
    download: async (path: string) => { const b = this.files.get(`${bucket}/${path}`); return b ? { data: new Blob([new Uint8Array(b)]), error: null } : { data: null, error: { message: "not found" } }; },
    upload: async (path: string, bytes: Uint8Array) => { if (this.failUpload > 0) { this.failUpload--; return { data: null, error: { message: "storage down" } }; } this.files.set(`${bucket}/${path}`, bytes); return { data: { path }, error: null }; },
    remove: async (paths: string[]) => { for (const p of paths) this.files.delete(`${bucket}/${p}`); return { data: null, error: null }; },
  }) };
}
class Q implements PromiseLike<Res> {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private filters: ((r: Row) => boolean)[] = []; private payload: Row | Row[] = {}; private _single: "one" | "maybe" | null = null;
  private _order: { col: string; asc: boolean } | null = null; private _limit = Infinity; private head = false; private wantCount = false; private returning = false;
  constructor(private db: FakeDb, private t: string) {}
  select(_c?: string, o?: { count?: string; head?: boolean }) { if (this.op === "select") this.op = "select"; else this.returning = true; if (o?.count) this.wantCount = true; if (o?.head) this.head = true; return this; }
  insert(p: Row | Row[]) { this.op = "insert"; this.payload = p; return this; }
  update(p: Row) { this.op = "update"; this.payload = p; return this; }
  delete() { this.op = "delete"; return this; }
  eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
  in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  gte(c: string, v: string) { this.filters.push((r) => String(r[c] ?? "") >= v); return this; }
  or(expr: string) { const parts = expr.split(",").map((x) => { const [c, op, ...v] = x.split("."); if (op !== "eq") throw new Error(`fake: unsupported or() op ${op}`); return [c, v.join(".")] as const; }); this.filters.push((r) => parts.some(([c, v]) => String(r[c]) === v)); return this; }
  order(c: string, o?: { ascending?: boolean }) { this._order = { col: c, asc: o?.ascending !== false }; return this; }
  limit(n: number) { this._limit = n; return this; }
  single() { this._single = "one"; return this; }
  maybeSingle() { this._single = "maybe"; return this; }
  then<A, B>(ok?: ((v: Res) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) { return Promise.resolve(this.run()).then(ok, bad); }
  private run(): Res {
    const rows = this.db.rows(this.t);
    const match = () => rows.filter((r) => this.filters.every((f) => f(r)));
    let out: Row[] = [];
    if (this.op === "insert") {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload];
      for (const p of list) {
        const row: Row = { id: randomUUID(), created_at: new Date().toISOString(), ...(DEFAULTS[this.t]?.() ?? {}), ...p };
        for (const cols of UNIQUE[this.t] ?? []) if (cols.every((c) => row[c] != null) && rows.some((r) => cols.every((c) => r[c] === row[c]))) return { data: null, error: { code: "23505", message: `duplicate key ${cols.join(",")}` } };
        rows.push(row); out.push(row);
      }
    } else if (this.op === "update") { out = match(); for (const r of out) Object.assign(r, this.payload); }
    else if (this.op === "delete") { out = match(); for (const r of out) rows.splice(rows.indexOf(r), 1); }
    else {
      out = match();
      if (this._order) { const { col, asc } = this._order; out = [...out].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (asc ? 1 : -1)); }
      out = out.slice(0, this._limit);
    }
    if (this.head) return { data: null, error: null, count: out.length };
    const copy = out.map((r) => ({ ...r }));
    if (this._single) {
      if (copy.length === 1) return { data: copy[0], error: null };
      if (copy.length === 0 && this._single === "maybe") return { data: null, error: null };
      return { data: null, error: { message: `expected one row, got ${copy.length}` } };
    }
    return { data: (this.op === "select" || this.returning) ? copy : null, error: null, count: this.wantCount ? copy.length : null };
  }
}
