import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { AuthCard } from "@/components/admin/auth-card";
import { SignInForm } from "@/components/admin/auth-forms";
import { getPermissions } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function LoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ error?: string; reset?: string }> }) {
  const { locale } = await params;
  const sp = await searchParams;
  setRequestLocale(locale);
  // Already signed in on this browser: go straight in. Only with staff permissions, or /admin would send them back here.
  if ((await getPermissions()).length > 0) redirect(`/${locale}/admin`);
  const t = await getTranslations("Admin");
  return (
    <AuthCard title={t("signInTitle")}>
      {sp.error === "forbidden" && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{t("errors.forbidden")}</p>}
      {sp.error === "link" && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{t("errors.link")}</p>}
      {sp.reset && <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{t("messages.reset")}</p>}
      <SignInForm locale={locale} />
      <Link href="/admin/forgot-password" className="block text-center text-sm underline">{t("forgotPassword")}</Link>
    </AuthCard>
  );
}
