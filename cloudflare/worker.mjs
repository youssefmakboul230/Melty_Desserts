// Entry point of the deployed Worker: the OpenNext app plus a scheduled job.
// Every 2 minutes Cloudflare calls scheduled(), which asks the app to send queued WhatsApp messages and retry failed ones.
// The job does nothing until a CRON_SECRET secret exists, so deploying this changes nothing by itself.
import worker, { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../.open-next/worker.js";

export { BucketCachePurge, DOQueueHandler, DOShardedTagCache };

const handlers = {
  fetch: (request, env, ctx) => worker.fetch(request, env, ctx),
  async scheduled(_event, env, ctx) {
    if (!env.CRON_SECRET || !env.NEXT_PUBLIC_SITE_URL) return;
    const request = new Request(new URL("/api/whatsapp/process", env.NEXT_PUBLIC_SITE_URL), { method: "POST", headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
    ctx.waitUntil(worker.fetch(request, env, ctx).then(async (r) => { if (!r.ok) console.error("whatsapp queue run failed", r.status); }));
  },
};

export default handlers;
