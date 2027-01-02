"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { disablePushAction, enablePushAction } from "@/server/push-actions";

type State = "loading" | "off" | "on" | "denied" | "ios" | "unsupported";
type Note = "sent" | "failed" | "testFailed" | null;
const FLAG = "melty-push";                                 // this device was turned on here before

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => { const x = a && new Uint8Array(a); return Boolean(x && x.length === b.length && x.every((v, i) => v === b[i])); };

/** The device's subscription for our current key; an older one is replaced. */
async function subscribe(publicKey: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register("/push-sw.js");
  const reg = await navigator.serviceWorker.ready;
  const key = bytes(publicKey);
  const old = await reg.pushManager.getSubscription();
  if (old && sameKey(old.options.applicationServerKey, key)) return old;
  if (old) { await disablePushAction(old.endpoint); await old.unsubscribe(); }
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/** One button on the admin home that turns "new order" notifications on for this phone or computer. */
export function PushCard({ publicKey }: { publicKey: string }) {
  const t = useTranslations("Admin.push");
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    let live = true;
    (async (): Promise<State> => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Mac") && navigator.maxTouchPoints > 1);
        return ios ? "ios" : "unsupported";
      }
      if (Notification.permission === "denied") return "denied";
      if (Notification.permission !== "granted" || !localStorage.getItem(FLAG)) return "off";
      // Turned on before: renew it quietly, so a changed address or key heals itself on the next visit.
      const sub = await subscribe(publicKey);
      return (await enablePushAction(sub.toJSON(), false)).ok ? "on" : "off";
    })().catch((): State => "off").then((s) => { if (live) setState(s); });
    return () => { live = false; };
  }, [publicKey]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setNote(null);
    try { await work(); } catch { setNote("failed"); } finally { setBusy(false); }
  };
  const turnOn = () => run(async () => {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") { if (permission === "denied") setState("denied"); return; }
    const r = await enablePushAction((await subscribe(publicKey)).toJSON(), true);
    if (!r.ok) { setNote("failed"); return; }
    localStorage.setItem(FLAG, "1");
    setState("on"); setNote(r.tested ? "sent" : "testFailed");
  });
  const turnOff = () => run(async () => {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await disablePushAction(sub.endpoint); await sub.unsubscribe(); }
    localStorage.removeItem(FLAG);
    setState("off");
  });

  if (state === "loading") return null;
  const small = "rounded-full border border-plum px-4 py-1.5 text-sm font-semibold transition hover:bg-plum hover:text-blush disabled:opacity-50";
  return (
    <section className="rounded-3xl border border-plum/10 bg-white p-5 shadow-sm">
      {state === "on" ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="me-auto font-semibold"><span aria-hidden>🔔 </span>{t("on")}</p>
          <button type="button" className={small} disabled={busy} onClick={turnOn}>{busy ? t("working") : t("test")}</button>
          <button type="button" className={small} disabled={busy} onClick={turnOff}>{t("turnOff")}</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="text-lg font-bold"><span aria-hidden>🔔 </span>{t("offTitle")}</h2>
            <p className="mt-1 text-sm text-plum-500">{t(state === "off" ? "offBody" : state)}</p>
          </div>
          {state === "off" && <button type="button" className="rounded-full bg-plum px-6 py-3 font-semibold text-blush transition hover:opacity-90 disabled:opacity-50" disabled={busy} onClick={turnOn}>{busy ? t("working") : t("enable")}</button>}
        </div>
      )}
      {note && <p role="status" className="mt-3 text-sm text-plum-500">{t(note)}</p>}
    </section>
  );
}
