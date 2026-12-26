"use client";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { MAX_PROOF_BYTES } from "@/lib/checkout/proof-file";
import { shrinkPhoto } from "@/lib/checkout/shrink-photo";
import { formatMoney } from "@/lib/store/money";
import { createClient } from "@/lib/supabase/client";
import { finishProofUploadAction, reportProofUploadFailureAction, startProofUploadAction, type UploadResult } from "@/server/order-actions";

type Props = {
  number: string; token: string; total: number; customerName: string;
  instapay: { link: string; accountName: string; accountHandle: string; instructions: string } | null;
  whatsapp: string | null;                // digits only
  awaitingProof: boolean;                 // status AWAITING_PAYMENT: the customer may pay and send proof
  rejection: { reason: string | null } | null;
};

function Copy({ value, label, done }: { value: string; label: string; done: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(value); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* clipboard blocked */ } }}
      className="rounded-full border border-plum/30 px-3 py-1 text-xs font-semibold transition hover:bg-plum hover:text-blush">{ok ? done : label}</button>
  );
}

/** InstaPay instructions + the two ways to submit proof (website upload, WhatsApp). Nothing here confirms or accepts a payment. */
export function PaymentPanel({ number, token, total, customerName, instapay, whatsapp, awaitingProof, rejection }: Props) {
  const t = useTranslations("Store.order");
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [fileName, setFileName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const amount = formatMoney(total, locale);
  const waText = t("waMessage", { name: customerName, number, total: amount });

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file || busy) { setResult({ ok: false, error: "invalid" }); return; }
    setBusy(true); setResult(null);
    // A dropped connection or a rejected request must not leave the button spinning forever
    const small = await shrinkPhoto(file);
    if (small.size > MAX_PROOF_BYTES) { setBusy(false); setResult({ ok: false, error: "too_large" }); return; }
    const r = await send(small).catch((): UploadResult => ({ ok: false, error: "server" }));
    setBusy(false); setResult(r);
    if (r.ok) router.refresh();
  }

  /** Ask for a one-file link, send the screenshot straight to private storage, then let the server check it. */
  async function send(file: File): Promise<UploadResult> {
    const ticket = await startProofUploadAction({ number, token, type: file.type, size: file.size });
    if (!ticket.ok) return ticket;
    const up = await createClient().storage.from("payment-proofs").uploadToSignedUrl(ticket.path, ticket.uploadToken, file, { contentType: file.type });
    if (up.error) {
      await reportProofUploadFailureAction({ number, token, message: up.error.message, size: file.size });
      return { ok: false, error: "server" };
    }
    return finishProofUploadAction({ number, token, path: ticket.path });
  }

  if (!awaitingProof) return null;
  return (
    <section className="space-y-6 rounded-3xl bg-white p-6 shadow-sm shadow-plum/5">
      <h2 className="font-display text-xl font-bold">{t("pay.title")}</h2>
      {rejection && <p role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-800">{rejection.reason ? t("proof.rejected", { reason: rejection.reason }) : t("proof.rejectedNoReason")}</p>}
      {instapay ? (
        <div className="space-y-4">
          <dl className="grid gap-3 rounded-2xl bg-blush/40 p-4 text-sm sm:grid-cols-2">
            <div><dt className="text-plum-500">{t("pay.amount")}</dt><dd className="mt-0.5 flex items-center gap-2 text-2xl font-bold tabular-nums">{amount}</dd></div>
            <div><dt className="text-plum-500">{t("pay.reference")}</dt><dd className="mt-0.5 flex items-center gap-2 text-xl font-bold" dir="ltr">{number} <Copy value={number} label={t("pay.copy")} done={t("pay.copied")} /></dd><p className="text-xs text-plum-500">{t("pay.referenceHint")}</p></div>
            {instapay.accountName && <div><dt className="text-plum-500">{t("pay.accountName")}</dt><dd className="mt-0.5 font-semibold">{instapay.accountName}</dd></div>}
            {instapay.accountHandle && <div><dt className="text-plum-500">{t("pay.accountHandle")}</dt><dd className="mt-0.5 flex items-center gap-2 font-semibold" dir="ltr">{instapay.accountHandle} <Copy value={instapay.accountHandle} label={t("pay.copy")} done={t("pay.copied")} /></dd></div>}
          </dl>
          <p className="text-sm text-plum-500">{t("pay.steps")}</p>
          {instapay.instructions && <p className="whitespace-pre-line text-sm">{instapay.instructions}</p>}
        </div>
      ) : <p className="rounded-2xl bg-blush/40 p-4 text-sm">{t("pay.notConfigured")}</p>}

      <div className="space-y-4 border-t border-plum/10 pt-5">
        <h3 className="font-display text-lg font-bold">{t("proof.title")}</h3>
        <form onSubmit={upload} className="space-y-3">
          <label className="flex cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 border-dashed border-plum/30 p-5 text-center transition hover:border-plum">
            <span className="font-semibold">{fileName || t("proof.choose")}</span>
            <span className="text-xs text-plum-300">{t("proof.hint")}</span>
            <input ref={fileRef} type="file" name="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { setFileName(e.target.files?.[0]?.name ?? ""); setResult(null); }} />
          </label>
          <button disabled={busy || !fileName} className="w-full rounded-full bg-plum px-6 py-3 font-semibold text-blush transition hover:bg-plum-700 disabled:cursor-not-allowed disabled:opacity-60">{busy ? t("proof.uploading") : t("proof.upload")}</button>
          {result && !result.ok && <p role="alert" className="text-sm text-red-700">{t(`proof.errors.${result.error}`)}</p>}
          {result?.ok && <p role="status" className="text-sm text-green-800">{t("proof.sent")}</p>}
        </form>
        {whatsapp && (
          <div className="space-y-2">
            <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer" className="flex w-full items-center justify-center rounded-full border-2 border-plum px-6 py-3 font-semibold transition hover:bg-plum hover:text-blush">{t("proof.whatsapp")}</a>
            <p className="text-center text-xs text-plum-500">{t("proof.whatsappNote")}</p>
          </div>
        )}
      </div>
    </section>
  );
}
