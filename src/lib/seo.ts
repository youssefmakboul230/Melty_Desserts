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

/** JSON-LD as a safe string for <script type="application/ld+json"> ("<" is escaped so content can never close the tag). */
export const jsonLdString = (data: unknown): string => JSON.stringify(data).replace(/</g, "\\u003c");

export const breadcrumbLd = (items: { name: string; path: string }[]) => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: absoluteUrl(it.path) })),
});

/** Brand-level structured data: who the business is and where it sells. Only facts the site itself states. */
export const brandLd = (locale: string, name: string, description: string) => [
  { "@context": "https://schema.org", "@type": "Organization", "@id": absoluteUrl("/#organization"), name: "Melty Desserts", alternateName: "ميلتي ديزرتس", url: absoluteUrl(`/${locale}`), logo: absoluteUrl("/brand/logo-square.png"), description, areaServed: { "@type": "Country", name: "Egypt" } },
  { "@context": "https://schema.org", "@type": "WebSite", "@id": absoluteUrl("/#website"), name, url: absoluteUrl(`/${locale}`), inLanguage: locale, publisher: { "@id": absoluteUrl("/#organization") } },
];
