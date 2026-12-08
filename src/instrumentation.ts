import type { Instrumentation } from "next";

/**
 * One searchable line per server error in the Worker logs (Cloudflare > Workers > melty-desserts > Logs).
 * The query string is dropped: it can carry a private order link or a phone number.
 */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  const e = error as { message?: string; digest?: string };
  console.error(JSON.stringify({
    event: "server_error", route: context.routePath, type: context.routeType, method: request.method,
    path: request.path.split("?")[0], message: String(e?.message ?? error).slice(0, 300), digest: e?.digest,
  }));
};
