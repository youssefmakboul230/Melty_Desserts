import type { Metadata } from "next";
import { Cairo, Inter, Playfair_Display } from "next/font/google";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { routing, isRtl } from "@/i18n/routing";
import { siteUrl } from "@/lib/seo";
import "../globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const cairo = Cairo({ subsets: ["arabic", "latin"], variable: "--font-cairo", display: "swap" });
const playfair = Playfair_Display({ subsets: ["latin"], variable: "--font-playfair", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "Melty Desserts", template: "%s | Melty Desserts" },
  description: "Premium chocolate and desserts.",
  applicationName: "Melty Desserts",
  // Google Search Console "HTML tag" verification code (optional, set NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION).
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ? { verification: { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION } } : {}),
  openGraph: { siteName: "Melty Desserts", type: "website", images: [{ url: "/brand/og-2.png", width: 2400, height: 1260, alt: "Melty Desserts" }] },
  twitter: { card: "summary_large_image", images: ["/brand/og-2.png"] },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return (
    <html lang={locale} dir={isRtl(locale) ? "rtl" : "ltr"} className={`${inter.variable} ${cairo.variable} ${playfair.variable}`}>
      <body className="min-h-screen antialiased">
        <noscript><style>{".reveal{opacity:1!important;transform:none!important}"}</style></noscript>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
