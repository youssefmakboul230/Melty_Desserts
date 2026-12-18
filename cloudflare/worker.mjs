// Entry point of the deployed Worker: the OpenNext app plus a scheduled job.
// Every 2 minutes Cloudflare calls scheduled(), which asks the app to send queued WhatsApp messages and retry failed ones,
// and to run the daily storage maintenance (that endpoint only does its work once a day).
// The job does nothing until a CRON_SECRET secret exists, so deploying this changes nothing by itself.
import worker, { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../.open-next/worker.js";

export { BucketCachePurge, DOQueueHandler, DOShardedTagCache };

const handlers = {
  fetch: (request, env, ctx) => {
    const url = new URL(request.url);
    if (url.protocol === "http:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      url.protocol = "https:";
      return Response.redirect(url.toString(), 308);
    }
    return worker.fetch(request, env, ctx);
  },
  async scheduled(_event, env, ctx) {
    if (!env.CRON_SECRET || !env.NEXT_PUBLIC_SITE_URL) return;
    for (const path of ["/api/whatsapp/process", "/api/meta/process", "/api/maintenance"]) {
      const request = new Request(new URL(path, env.NEXT_PUBLIC_SITE_URL), { method: "POST", headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
      ctx.waitUntil(worker.fetch(request, env, ctx).then(async (r) => { if (!r.ok) console.error("scheduled job failed", path, r.status); }));
    }
  },
};

export default handlers;
