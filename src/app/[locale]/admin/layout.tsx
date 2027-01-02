import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";

/** Lets staff add the admin to a phone's home screen. iPhones only allow notifications from there. */
export const metadata: Metadata = { manifest: "/admin.webmanifest", appleWebApp: { capable: true, title: "Melty" } };

/** Browser code of the admin gets every text. The shop sends its visitors only the shop's own (see (site)/layout.tsx). */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <NextIntlClientProvider>{children}</NextIntlClientProvider>;
}
