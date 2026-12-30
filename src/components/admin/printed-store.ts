import { MAX_BATCHES, parseBatches, type PrintedBatch } from "@/lib/admin/receipt-sheets";

/** Which sheets were already printed, remembered in this browser only (for useSyncExternalStore). Newest first. */
const KEY = "melty_printed_receipts";
const EMPTY: PrintedBatch[] = [];
const listeners = new Set<() => void>();
let cache: { raw: string | null; batches: PrintedBatch[] } = { raw: null, batches: EMPTY };
let memory: PrintedBatch[] | null = null;   // used only if localStorage is unavailable

export function getPrinted(): PrintedBatch[] {
  if (memory) return memory;
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(KEY); } catch { return cache.batches; }
  if (raw !== cache.raw) cache = { raw, batches: raw ? parseBatches(raw) : EMPTY };
  return cache.batches;
}
export const getPrintedServer = (): PrintedBatch[] => EMPTY;

export function subscribePrinted(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY || e.key === null) cb(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(cb); window.removeEventListener("storage", onStorage); };
}

function write(next: PrintedBatch[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
    memory = null;
  } catch {
    memory = next;
  }
  listeners.forEach((l) => l());
}

export const addPrinted = (sheets: string[][]) => {
  const at = new Date().toISOString();
  write([...sheets.map((ids) => ({ at, ids })), ...getPrinted()].slice(0, MAX_BATCHES));
};
export const removePrinted = (batch: PrintedBatch) => write(getPrinted().filter((b) => b !== batch));
