import { z } from "zod";

/** The push services of Chrome/Edge/Samsung (Google), Firefox, Safari and Windows. We never call any other address a browser hands us. */
const HOSTS = /^(?:fcm\.googleapis\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]*\.?push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;

const key = (bytes: number) => z.string().max(200).regex(/^[A-Za-z0-9_-]+=*$/).refine((v) => Buffer.from(v, "base64url").length === bytes);

export const endpointSchema = z.string().max(1000).refine((v) => {
  try { const u = new URL(v); return u.protocol === "https:" && !u.port && !u.username && HOSTS.test(u.hostname); } catch { return false; }
});
export const subscriptionSchema = z.object({ endpoint: endpointSchema, keys: z.object({ p256dh: key(65), auth: key(16) }) });
export type PushSubscriptionData = z.infer<typeof subscriptionSchema>;
