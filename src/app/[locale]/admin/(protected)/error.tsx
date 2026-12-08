"use client";
import { useTranslations } from "next-intl";

/** A failed admin page keeps the header and offers a retry. The code helps find the matching line in the Worker logs. */
export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("Admin.crash");
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <div role="alert" className="mx-auto max-w-lg space-y-4 rounded-3xl bg-white p-8 text-center shadow-sm shadow-plum/5">
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <p className="text-plum-500">{t("body")}</p>
      {digest && <p className="text-xs text-plum-500" dir="ltr">{digest}</p>}
      <button type="button" onClick={() => retry()} className="rounded-full bg-plum px-8 py-3 font-semibold text-blush">{t("retry")}</button>
    </div>
  );
}
