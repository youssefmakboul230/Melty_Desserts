import { NextIntlClientProvider } from "next-intl";

/** Browser code of the admin gets every text. The shop sends its visitors only the shop's own (see (site)/layout.tsx). */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <NextIntlClientProvider>{children}</NextIntlClientProvider>;
}
