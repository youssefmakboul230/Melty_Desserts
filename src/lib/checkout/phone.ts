/** Phone numbers are stored in international form. Egyptian mobiles may be typed as 01XXXXXXXXX, 201XXXXXXXXX or +201XXXXXXXXX. */
const ARABIC_DIGITS = /[\u0660-\u0669]/g;
const PERSIAN_DIGITS = /[\u06F0-\u06F9]/g;

export function normalizePhone(raw: string): string | null {
  let s = raw
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(PERSIAN_DIGITS, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  const eg = /^(?:\+?20|0)?(1[0125]\d{8})$/.exec(s);
  if (eg) return `+20${eg[1]}`;
  if (/^\+[1-9]\d{7,14}$/.test(s)) return s;       // other countries: must be typed with the + country code
  return null;
}

/** wa.me wants digits only. */
export const waDigits = (e164: string): string => e164.replace(/\D/g, "");
