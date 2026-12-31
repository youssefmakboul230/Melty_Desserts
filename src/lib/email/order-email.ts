import { eachText, splitItemLabel } from "@/lib/item-label";
import { formatMoney } from "@/lib/store/money";

/** One order as the owner's email needs it. Numbers and text come from the database, never from the browser. */
export type OrderEmailInput = {
  id: string; number: string; createdAt: string; source: string; status: string; paymentMethod: string; paymentStatus: string;
  name: string; phone: string; whatsapp: string | null;
  zone: string | null; address: string; addressDetails: string | null; notes: string | null; lat: number | null; lng: number | null; distanceKm: number | null;
  items: { name: string; label: string | null; sku: string | null; qty: number; unit: number; total: number }[];
  subtotal: number; deliveryFee: number; discount: number; discountCode: string | null; loyaltyDiscount: number; loyaltyPoints: number; total: number;
};
export type EmailContent = { subject: string; html: string; text: string };

const SOURCES: Record<string, string> = { WEBSITE: "الموقع", WHATSAPP: "واتساب", ADMIN: "لوحة التحكم", SHOPIFY: "Shopify" };
const METHODS: Record<string, string> = { COD: "الدفع عند الاستلام", INSTAPAY: "إنستاباي" };
const STATUSES: Record<string, string> = {
  AWAITING_PAYMENT: "في انتظار الدفع", AWAITING_PAYMENT_VERIFICATION: "جارٍ التحقق من الدفع", CONFIRMED: "مؤكد", PREPARING: "قيد التحضير",
  READY_FOR_DELIVERY: "جاهز للتوصيل", OUT_FOR_DELIVERY: "خرج للتوصيل", DELIVERED: "تم التوصيل", CANCELLED: "ملغي",
};
const PAY: Record<string, string> = { UNPAID: "غير مدفوع", AWAITING_VERIFICATION: "بانتظار التحقق", PAID: "مدفوع", REJECTED: "مرفوض", REFUND_REVIEW: "مراجعة استرداد", REFUNDED: "تم الاسترداد" };

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** What is in a box, one kind per line. */
const inside = (i: { label: string | null; qty: number }): string[] => {
  const { choices } = splitItemLabel(i.label);
  return [...(choices.length && i.qty > 1 ? [eachText("ar")] : []), ...choices.map((c) => (c.n === null ? `- ${c.name}` : `${c.n} × ${c.name}`))];
};

type Row = { label: string; value: string; href?: string; ltr?: boolean };

/** The "new order" email to the shop owner, in Arabic, as HTML and plain text. Customers type the text in it, so every value is escaped. */
export function orderEmail(o: OrderEmailInput, siteUrl: string): EmailContent {
  const money = (n: number) => formatMoney(n, "ar");
  const adminUrl = `${siteUrl.replace(/\/+$/, "")}/ar/admin/orders/${o.id}`;
  const date = new Intl.DateTimeFormat("ar-EG", { dateStyle: "full", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(o.createdAt));
  const contact = (label: string, value: string, scheme: "tel:+" | "https://wa.me/"): Row => {
    const digits = value.replace(/\D/g, "");
    // Shopify orders without a phone carry a made-up "shp-..." value, which must not become a link.
    return /^\+?[\d\s()-]+$/.test(value) && digits.length >= 8 ? { label, value, ltr: true, href: `${scheme}${digits.replace(/^0(?=1\d{9}$)/, "20")}` } : { label, value, ltr: true };
  };
  const customer: Row[] = [
    { label: "الاسم", value: o.name },
    contact("الموبايل", o.phone, "tel:+"),
    contact("واتساب", o.whatsapp || o.phone, "https://wa.me/"),
  ];
  const delivery: Row[] = [
    ...(o.zone ? [{ label: "المنطقة", value: o.zone }] : []),
    { label: "العنوان", value: o.address },
    ...(o.addressDetails ? [{ label: "تفاصيل العنوان", value: o.addressDetails }] : []),
    ...(o.distanceKm != null ? [{ label: "المسافة", value: `${o.distanceKm} كم` }] : []),
    ...(o.lat != null && o.lng != null ? [{ label: "الخريطة", value: "افتح الموقع على الخريطة", href: `https://www.google.com/maps?q=${o.lat},${o.lng}` }] : []),
  ];
  const payment: Row[] = [
    { label: "طريقة الدفع", value: METHODS[o.paymentMethod] ?? o.paymentMethod },
    { label: "حالة الدفع", value: PAY[o.paymentStatus] ?? o.paymentStatus },
    { label: "حالة الأوردر", value: STATUSES[o.status] ?? o.status },
    { label: "جاي من", value: SOURCES[o.source] ?? o.source },
  ];
  const totals: Row[] = [
    { label: "المجموع الفرعي", value: money(o.subtotal) },
    { label: "التوصيل", value: o.deliveryFee === 0 ? "مجاني" : money(o.deliveryFee) },
    ...(o.discount > 0 ? [{ label: o.discountCode ? `الخصم (${o.discountCode})` : "الخصم", value: `- ${money(o.discount)}` }] : []),
    ...(o.loyaltyDiscount > 0 ? [{ label: `خصم النقاط (${o.loyaltyPoints} نقطة)`, value: `- ${money(o.loyaltyDiscount)}` }] : []),
  ];

  const subject = oneLine(`أوردر جديد ${o.number}: ${money(o.total)} - ${o.name}`).slice(0, 200);

  const textRows = (rows: Row[]) => rows.map((r) => `${r.label}: ${r.value}${r.href?.startsWith("https://") ? ` (${r.href})` : ""}`);
  const text = [
    `أوردر جديد رقم ${o.number}`, date, "",
    "المنتجات:",
    ...o.items.flatMap((i) => [`• ${i.name}${splitItemLabel(i.label).size ? ` (${splitItemLabel(i.label).size})` : ""}${i.sku ? ` [${i.sku}]` : ""}: ${i.qty} × ${money(i.unit)} = ${money(i.total)}`, ...inside(i).map((l) => `  ${l}`)]), "",
    ...textRows(totals), `الإجمالي: ${money(o.total)}`, "",
    ...(o.notes ? [`ملاحظة العميل: ${o.notes}`, ""] : []),
    "العميل:", ...textRows(customer), "",
    "التوصيل:", ...textRows(delivery), "",
    "الدفع والحالة:", ...textRows(payment), "",
    `افتح الأوردر في لوحة التحكم: ${adminUrl}`,
  ].join("\n");

  const cell = "padding:6px 0;vertical-align:top;";
  const htmlRows = (rows: Row[]) => rows.map((r) => {
    const v = r.ltr ? `<span dir="ltr">${esc(r.value)}</span>` : esc(r.value);
    return `<tr><td style="${cell}color:#7a5c70;width:130px">${esc(r.label)}</td><td style="${cell}font-weight:600">${r.href ? `<a href="${esc(r.href)}" style="color:#7b2d5b">${v}</a>` : v}</td></tr>`;
  }).join("");
  const section = (title: string, rows: Row[]) => `<h2 style="font-size:16px;margin:24px 0 6px;color:#7b2d5b">${title}</h2><table role="presentation" width="100%" style="border-collapse:collapse;font-size:15px">${htmlRows(rows)}</table>`;
  const th = "padding:8px 4px;border-bottom:2px solid #ecd9e4;color:#7a5c70;font-weight:600;";
  const td = "padding:10px 4px;border-bottom:1px solid #f3e6ee;vertical-align:top;";
  const items = o.items.map((i) => `<tr><td style="${td}"><strong>${esc(i.name)}</strong>${[splitItemLabel(i.label).size ?? "", ...inside(i)].filter(Boolean).map((l) => `<br><span style="color:#7a5c70;font-size:13px">${esc(l)}</span>`).join("")}${i.sku ? `<br><span dir="ltr" style="color:#a58a9b;font-size:12px">${esc(i.sku)}</span>` : ""}</td><td align="center" style="${td}font-weight:700">${i.qty}</td><td align="left" style="${td}white-space:nowrap">${esc(money(i.unit))}</td><td align="left" style="${td}white-space:nowrap;font-weight:600">${esc(money(i.total))}</td></tr>`).join("");
  const sums = totals.map((r) => `<tr><td style="padding:4px;color:#7a5c70">${esc(r.label)}</td><td align="left" style="padding:4px">${esc(r.value)}</td></tr>`).join("");
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:16px;background:#fbf4f8;font-family:Tahoma,Arial,sans-serif;color:#3d1a30">
<div dir="rtl" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;padding:24px;text-align:right">
<p style="margin:0;color:#7a5c70;font-size:14px">أوردر جديد من Melty Desserts</p>
<h1 style="margin:4px 0;font-size:22px"><span dir="ltr">${esc(o.number)}</span></h1>
<p style="margin:0;color:#7a5c70;font-size:14px">${esc(date)}</p>
<p style="margin:16px 0;font-size:26px;font-weight:700;color:#7b2d5b">${esc(money(o.total))}</p>
${o.notes ? `<p style="margin:16px 0;padding:12px;background:#fff6d9;border-radius:10px;font-size:15px"><strong>ملاحظة العميل:</strong> ${esc(o.notes).replace(/\r?\n/g, "<br>")}</p>` : ""}
<table role="presentation" width="100%" style="border-collapse:collapse;font-size:15px"><tr><th align="right" style="${th}">المنتج</th><th align="center" style="${th}">الكمية</th><th align="left" style="${th}">السعر</th><th align="left" style="${th}">المبلغ</th></tr>${items}</table>
<table role="presentation" width="100%" style="border-collapse:collapse;font-size:15px;margin-top:8px">${sums}<tr><td style="padding:8px 4px;font-weight:700;font-size:17px;border-top:2px solid #ecd9e4">الإجمالي</td><td align="left" style="padding:8px 4px;font-weight:700;font-size:17px;border-top:2px solid #ecd9e4">${esc(money(o.total))}</td></tr></table>
${section("العميل", customer)}${section("التوصيل", delivery)}${section("الدفع والحالة", payment)}
<p style="margin:28px 0 4px;text-align:center"><a href="${esc(adminUrl)}" style="display:inline-block;background:#7b2d5b;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:700">افتح الأوردر في لوحة التحكم</a></p>
</div></body></html>`;
  return { subject, html, text };
}
