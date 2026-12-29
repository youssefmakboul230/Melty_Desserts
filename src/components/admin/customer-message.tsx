"use client";
import { useRef, useState } from "react";

type Labels = { title: string; hint: string; copy: string; copied: string; open: string };

/** Ready-made order message in one language: staff may edit it, then copy it or open it in their own WhatsApp. Nothing is sent from here. */
export function CustomerMessage({ message, lang, digits, labels }: { message: string; lang: "ar" | "en"; digits: string; labels: Labels }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(message);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      box.current?.select();                                // clipboard blocked: leave it selected for a manual copy
    }
  }

  return (
    <section className="space-y-3 rounded-2xl bg-white p-5">
      <h2 className="text-xl font-bold">{labels.title}</h2>
      <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} rows={12} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} aria-label={labels.title}
        className="w-full rounded-xl border border-plum/20 bg-white px-3 py-2 text-sm" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={copy} className="rounded-full bg-plum px-5 py-2 text-sm font-semibold text-blush transition hover:bg-plum-700">{copied ? labels.copied : labels.copy}</button>
        <a href={`https://wa.me/${digits}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className="rounded-full border border-plum px-5 py-2 text-sm font-semibold">{labels.open} ↗</a>
      </div>
      <p className="text-xs text-plum-500">{labels.hint}</p>
    </section>
  );
}
