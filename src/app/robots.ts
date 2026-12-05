import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/en/admin", "/ar/admin", "/api/", "/auth/", "/en/cart", "/ar/cart"] }],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
