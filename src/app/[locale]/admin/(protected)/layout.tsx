import { setRequestLocale } from "next-intl/server";
import { AdminShell } from "@/components/admin/admin-shell";
import { requireStaffPage } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Every page under /admin (protected) is authorized on the server before anything renders. */
export default async function ProtectedAdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { permissions } = await requireStaffPage(locale);
  return <AdminShell locale={locale} permissions={permissions}>{children}</AdminShell>;
}
