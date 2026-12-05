import { routing } from "@/i18n/routing";

/** Canonical site origin. Set NEXT_PUBLIC_SITE_URL in production (workers.dev URL now, the .com later). */
export const siteUrl = (): string => (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export const absoluteUrl = (path: string): string => `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;

/** Locale-prefixed path, e.g. localePath("ar", "/shop") -> "/ar/shop"; home is "/ar". */
export const localePath = (locale: string, path = ""): string => `/${locale}${path === "/" ? "" : path}`;

/** Canonical + hreflang alternates for a page, so each language version is indexed separately and cross-linked. */
export function pageAlternates(locale: string, path = "") {
  const languages: Record<string, string> = {};
  for (const l of routing.locales) languages[l] = absoluteUrl(localePath(l, path));
  languages["x-default"] = absoluteUrl(localePath(routing.defaultLocale, path));
  return { canonical: absoluteUrl(localePath(locale, path)), languages };
}
