"use client";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { requestPasswordResetAction, signInAction, updatePasswordAction, type FormState } from "@/server/auth-actions";

const input = "w-full rounded-xl border border-plum/20 bg-white px-4 py-3 text-plum outline-none focus:border-plum focus:ring-2 focus:ring-plum/20";
const button = "w-full rounded-full bg-plum px-5 py-3 font-medium text-blush transition hover:bg-plum-700 disabled:opacity-60";

function Notice({ state, ns }: { state: FormState; ns: string }) {
  const t = useTranslations(ns);
  if (state?.error) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{t(`errors.${state.error}`)}</p>;
  if (state?.message) return <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{t(`messages.${state.message}`)}</p>;
  return null;
}

export function SignInForm({ locale }: { locale: string }) {
  const t = useTranslations("Admin");
  const [state, action, pending] = useActionState(signInAction, undefined);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="locale" value={locale} />
      <label className="block space-y-1.5 text-sm font-medium">{t("email")}
        <input name="email" type="email" autoComplete="username" required maxLength={254} className={input} />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">{t("password")}
        <input name="password" type="password" autoComplete="current-password" required maxLength={200} className={input} />
      </label>
      <label className="flex cursor-pointer items-center gap-2.5 py-1 text-sm font-medium">
        <input name="remember" type="checkbox" defaultChecked className="size-5 shrink-0 accent-plum" />
        <span>{t("rememberMe")}<span className="block text-xs font-normal text-plum-300">{t("rememberMeHint")}</span></span>
      </label>
      <Notice state={state} ns="Admin" />
      <button className={button} disabled={pending}>{pending ? t("signingIn") : t("signIn")}</button>
    </form>
  );
}

export function ForgotPasswordForm() {
  const t = useTranslations("Admin");
  const [state, action, pending] = useActionState(requestPasswordResetAction, undefined);
  return (
    <form action={action} className="space-y-4">
      <label className="block space-y-1.5 text-sm font-medium">{t("email")}
        <input name="email" type="email" autoComplete="username" required maxLength={254} className={input} />
      </label>
      <Notice state={state} ns="Admin" />
      <button className={button} disabled={pending}>{t("sendResetLink")}</button>
    </form>
  );
}

export function ResetPasswordForm({ locale }: { locale: string }) {
  const t = useTranslations("Admin");
  const [state, action, pending] = useActionState(updatePasswordAction, undefined);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="locale" value={locale} />
      <label className="block space-y-1.5 text-sm font-medium">{t("newPassword")}
        <input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} className={input} />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">{t("confirmPassword")}
        <input name="confirm" type="password" autoComplete="new-password" required minLength={10} maxLength={128} className={input} />
      </label>
      <p className="text-xs text-plum-300">{t("passwordRules")}</p>
      <Notice state={state} ns="Admin" />
      <button className={button} disabled={pending}>{t("updatePassword")}</button>
    </form>
  );
}
