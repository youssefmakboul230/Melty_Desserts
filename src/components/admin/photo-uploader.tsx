"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { addImageAction, reportUploadFailureAction } from "@/server/erp-actions";

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" };
const MAX = 25 * 1024 * 1024;

/** Uploads originals straight to the product-images bucket with the signed-in staff session (storage policy: catalog.manage). */
export function PhotoUploader({ productId, labels }: { productId: string; labels: { choose: string; uploading: string; tooBig: string; badType: string; failed: string; done: string } }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setMsg(labels.uploading);
    const supabase = createClient();
    let ok = 0; let problem: string | null = null;
    for (const file of Array.from(files)) {
      const ext = TYPES[file.type];
      if (!ext) { problem = labels.badType; continue; }
      if (file.size > MAX) { problem = labels.tooBig; continue; }
      const path = `${productId}/${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from("product-images").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
      if (up.error) { problem = labels.failed; await reportUploadFailureAction({ message: up.error.message, size: file.size }); continue; }
      const r = await addImageAction({ productId, path });
      if (!r.ok) { await supabase.storage.from("product-images").remove([path]); problem = labels.failed; continue; }
      ok++;
    }
    if (input.current) input.current.value = "";
    setBusy(false); setMsg(problem ?? (ok ? labels.done : null));
    if (ok) router.refresh();
  }
  return (
    <div className="space-y-2">
      <label className={`inline-flex cursor-pointer items-center rounded-full border-2 border-plum px-6 py-3 text-sm font-semibold transition hover:bg-plum hover:text-blush ${busy ? "pointer-events-none opacity-60" : ""}`}>
        {busy ? labels.uploading : labels.choose}
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple className="sr-only" onChange={(e) => void onFiles(e.target.files)} />
      </label>
      {msg && <p role="status" className="text-sm text-plum-500">{msg}</p>}
    </div>
  );
}
