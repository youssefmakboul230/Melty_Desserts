import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthCard } from "@/components/admin/auth-card";
import { ResetPasswordForm } from "@/components/admin/auth-forms";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Admin");
  return <AuthCard title={t("resetPassword")}><ResetPasswordForm locale={locale} /></AuthCard>;
}
