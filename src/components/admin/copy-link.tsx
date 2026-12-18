"use client";
import { useState } from "react";

/** Copies a link so staff can paste it to the delivery person. Falls back to a prompt when the clipboard is blocked. */
export function CopyLink({ url, label, done }: { url: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(label, url);
    }
  }
  return (
    <button type="button" onClick={copy} aria-live="polite" className="rounded-full border border-plum px-4 py-1.5 text-sm font-semibold transition hover:bg-plum hover:text-blush">
      {copied ? done : label}
    </button>
  );
}
