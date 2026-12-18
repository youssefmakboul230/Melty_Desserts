/** Works out where a visit came from. Pure functions so they can be tested; the browser code feeds them the URL and referrer. */
export type Touch = { source: string; medium: string; campaign: string | null; referrerHost: string | null };

const SEARCH: Record<string, string> = { google: "google", bing: "bing", duckduckgo: "duckduckgo", yahoo: "yahoo", yandex: "yandex", ecosia: "ecosia", baidu: "baidu" };
const SOCIAL: Record<string, string> = { facebook: "facebook", instagram: "instagram", tiktok: "tiktok", twitter: "twitter", x: "twitter", t: "telegram", youtube: "youtube", pinterest: "pinterest", snapchat: "snapchat", linkedin: "linkedin", whatsapp: "whatsapp", wa: "whatsapp", l: "facebook", lm: "facebook", m: "facebook" };

const clean = (v: string | null | undefined, max: number) => {
  const s = (v ?? "").trim().toLowerCase().replace(/[^\p{L}\p{N}_.\-+ /:]/gu, "").slice(0, max);
  return s || null;
};

/** "l.instagram.com" and "www.google.com.eg" -> the brand word used in SOCIAL / SEARCH. */
function brand(host: string): string {
  const parts = host.replace(/^www\./, "").split(".");
  const skip = new Set(["com", "co", "org", "net", "eg", "m", "l", "lm", "mobile", "web"]);
  const meaningful = parts.filter((p) => !skip.has(p));
  return meaningful[meaningful.length - 1] ?? parts[0] ?? host;
}

export function classifyTouch(search: string, referrer: string, ownHost: string): Touch {
  const q = new URLSearchParams(search);
  const utmSource = clean(q.get("utm_source"), 80);
  const utmMedium = clean(q.get("utm_medium"), 60);
  const campaign = clean(q.get("utm_campaign"), 100);
  let refHost: string | null = null;
  try { if (referrer) refHost = new URL(referrer).hostname.toLowerCase().slice(0, 100); } catch { /* not a URL */ }
  const own = refHost && ownHost && refHost.replace(/^www\./, "") === ownHost.replace(/^www\./, "");
  const externalHost = refHost && !own ? refHost : null;

  if (utmSource) return { source: utmSource, medium: utmMedium ?? "campaign", campaign, referrerHost: externalHost };
  if (q.get("fbclid")) return { source: "facebook", medium: utmMedium ?? "paid", campaign, referrerHost: externalHost };
  if (q.get("gclid")) return { source: "google", medium: utmMedium ?? "cpc", campaign, referrerHost: externalHost };
  if (q.get("ttclid")) return { source: "tiktok", medium: utmMedium ?? "paid", campaign, referrerHost: externalHost };
  if (externalHost) {
    const b = brand(externalHost);
    if (SEARCH[b]) return { source: SEARCH[b], medium: "organic", campaign, referrerHost: externalHost };
    if (SOCIAL[b]) return { source: SOCIAL[b], medium: "social", campaign, referrerHost: externalHost };
    return { source: externalHost.replace(/^www\./, ""), medium: "referral", campaign, referrerHost: externalHost };
  }
  return { source: "direct", medium: "none", campaign, referrerHost: null };
}

export function deviceOf(width: number): "mobile" | "tablet" | "desktop" {
  return width < 640 ? "mobile" : width < 1024 ? "tablet" : "desktop";
}

/** Page paths are stored without the language prefix, query string or order numbers/tokens. */
export function cleanPath(pathname: string): string {
  const p = pathname.replace(/^\/(en|ar)(?=\/|$)/, "") || "/";
  return p.replace(/^\/order\/[^/]+/, "/order").replace(/^\/track\/[^/]+/, "/track").slice(0, 200);
}
