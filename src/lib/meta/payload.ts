/**
 * Builds a Conversions API event. Pure functions (no network, no secrets) so the rules are unit-tested.
 * Meta rules followed: normalise, then SHA-256 for name/phone/country; fbp, fbc, IP and user agent are sent as they are; empty fields are left out.
 */
export const sha256Hex = async (v: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Digits only, with country code, no "+" or leading zeros: +20 100 123 4567 -> 201001234567. */
export const normPhone = (p: string): string | null => {
  const d = p.replace(/\D/g, "").replace(/^0+/, "");
  return d.length >= 8 && d.length <= 15 ? d : null;
};
export const normName = (n: string): string => n.trim().toLowerCase().replace(/[\s]+/g, " ");
export const splitName = (full: string): { first?: string; last?: string } => {
  const parts = normName(full).split(" ").filter(Boolean);
  return parts.length === 0 ? {} : parts.length === 1 ? { first: parts[0] } : { first: parts[0], last: parts[parts.length - 1] };
};

export type EventBundle = {
  event_id: string; event_name: string; event_time: number;
  order: { number: string; total: number | string; name: string; phone: string };
  items: { variant_id: string; qty: number }[];
  ctx: { consent: boolean; fbp: string | null; fbc: string | null; client_ip: string | null; client_user_agent: string | null; source_url: string | null } | null;
};

export async function buildEvent(b: EventBundle): Promise<Record<string, unknown>> {
  const { first, last } = splitName(b.order.name);
  const ph = normPhone(b.order.phone);
  const user: Record<string, unknown> = { country: [await sha256Hex("eg")] };
  if (ph) user.ph = [await sha256Hex(ph)];
  if (first) user.fn = [await sha256Hex(first)];
  if (last) user.ln = [await sha256Hex(last)];
  if (b.ctx?.fbp) user.fbp = b.ctx.fbp;
  if (b.ctx?.fbc) user.fbc = b.ctx.fbc;
  if (b.ctx?.client_ip) user.client_ip_address = b.ctx.client_ip;
  if (b.ctx?.client_user_agent) user.client_user_agent = b.ctx.client_user_agent;
  return {
    event_name: b.event_name,
    event_time: b.event_time,
    event_id: b.event_id,
    action_source: "website",
    ...(b.ctx?.source_url ? { event_source_url: b.ctx.source_url } : {}),
    user_data: user,
    custom_data: {
      value: Number(Number(b.order.total).toFixed(2)),
      currency: "EGP",
      order_id: b.order.number,
      content_type: "product",
      content_ids: b.items.map((i) => i.variant_id),
      num_items: b.items.reduce((n, i) => n + i.qty, 0),
    },
  };
}
