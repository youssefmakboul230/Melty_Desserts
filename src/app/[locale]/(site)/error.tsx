"use client";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { recoverFromStaleAssets } from "@/lib/chunk-recovery";

export default function SiteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { recoverFromStaleAssets(error); }, [error]);
  const t = useTranslations("Store.error");
  return (
    <div role="alert" className="mx-auto max-w-md space-y-4 px-4 py-24 text-center">
      <h1 className="font-display text-3xl font-semibold">{t("title")}</h1>
      <p className="text-plum-300">{t("body")}</p>
      <button type="button" onClick={() => retry()} className="rounded-full bg-plum px-8 py-3 font-semibold text-blush hover:bg-plum-700">{t("retry")}</button>
    </div>
  );
}
