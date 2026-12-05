import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthCard } from "@/components/admin/auth-card";
import { ForgotPasswordForm } from "@/components/admin/auth-forms";

export default async function ForgotPasswordPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Admin");
  return <AuthCard title={t("forgotPassword")}><ForgotPasswordForm /></AuthCard>;
}
