import { normalizeDigits } from "@/lib/whatsapp/digits";

/** Very small rule-based understanding of what a customer typed. Anything it does not understand goes to a human. */
export type Intent = { kind: "status" | "human" | "greeting" | "unknown"; orderNumber: string | null };

export function extractOrderNumber(text: string): string | null {
  const m = /\bMD\s*-?\s*(\d{4,8})\b/i.exec(normalizeDigits(text));
  return m ? `MD-${m[1]}` : null;
}
export function classify(text: string | null): Intent {
  const raw = (text ?? "").trim();
  const t = normalizeDigits(raw).toLowerCase();
  const orderNumber = extractOrderNumber(raw);
  if (!t) return { kind: "unknown", orderNumber };
  if (t === "2" || /\b(agent|human|person|support|staff|team|call me|speak|talk)\b/.test(t) || /(موظف|خدمة العملاء|خدمه العملاء|اكلم|أكلم|عايز اتكلم|عاوز اتكلم|كلمني|ممثل)/.test(t)) return { kind: "human", orderNumber };
  if (t === "1" || orderNumber || /\b(status|track|where|order)\b/.test(t) || /(حالة|حاله|طلبي|فين|الطلب|اوردر|أوردر)/.test(t)) return { kind: "status", orderNumber };
  if (/^(hi|hello|hey|menu|start|help|good (morning|evening))\b/.test(t) || /^(مرحبا|اهلا|أهلا|السلام|هاي|ازيك|سلام|صباح|مساء|قائمة|مساعدة)/.test(t)) return { kind: "greeting", orderNumber };
  return { kind: "unknown", orderNumber };
}
