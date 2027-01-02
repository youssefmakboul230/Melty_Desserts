// Entry point of the deployed Worker: the OpenNext app plus a scheduled job.
// Every minute Cloudflare calls scheduled(), which runs ONE of four jobs in turn: new-order phone notifications and emails to the owner, queued WhatsApp messages, queued Meta events, the daily
// storage maintenance (that endpoint only does its work once a day). One at a time, because all calls made by a run share the 50 outgoing
// requests that Workers Free allows.
// The job does nothing until a CRON_SECRET secret exists, so deploying this changes nothing by itself.
import { isPhotoPath, servePage, servePhoto } from "./cache.mjs";
import worker, { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../.open-next/worker.js";

export { BucketCachePurge, DOQueueHandler, DOShardedTagCache };

const JOBS = ["/api/email/process", "/api/whatsapp/process", "/api/meta/process", "/api/maintenance"];

const handlers = {
  fetch: (request, env, ctx) => {
    const url = new URL(request.url);
    if (url.protocol === "http:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      url.protocol = "https:";
      return Response.redirect(url.toString(), 308);
    }
    // The old workers.dev address sends visitors (and Google) to the real domain. /api/ is left alone so webhooks registered
    // with the old address keep working until they are updated.
    if (env.NEXT_PUBLIC_SITE_URL && url.hostname.endsWith(".workers.dev") && !url.pathname.startsWith("/api/")) {
      const site = new URL(env.NEXT_PUBLIC_SITE_URL);
      if (site.hostname !== url.hostname) return Response.redirect(`${site.origin}${url.pathname}${url.search}`, 308);
    }
    if (isPhotoPath(url.pathname)) return servePhoto(request, ctx, env.NEXT_PUBLIC_SUPABASE_URL);
    // Every deploy has its own version id, so an old page never points at script files that are gone.
    return servePage(request, ctx, env.CF_VERSION_METADATA?.id ?? "dev", (r) => worker.fetch(r, env, ctx));
  },
  async scheduled(event, env, ctx) {
    if (!env.CRON_SECRET || !env.NEXT_PUBLIC_SITE_URL) return;
    const path = JOBS[Math.floor(event.scheduledTime / 60_000) % JOBS.length];
    const request = new Request(new URL(path, env.NEXT_PUBLIC_SITE_URL), { method: "POST", headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
    ctx.waitUntil(worker.fetch(request, env, ctx).then(async (r) => { if (!r.ok) console.error("scheduled job failed", path, r.status); }));
  },
};

export default handlers;
