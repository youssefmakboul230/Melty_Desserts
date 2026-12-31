import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OrderItemsEditor } from "@/components/admin/order-items-editor";
import { Link } from "@/i18n/navigation";
import { canEditItems } from "@/lib/admin/order-edit";
import { staffDb } from "@/server/admin-data";
import { requireStaffPage } from "@/server/auth";
import { sellableVariants } from "@/server/staff-order-data";

export const dynamic = "force-dynamic";

export default async function EditOrderPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requireStaffPage(locale, "orders.adjust_price");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const t = await getTranslations({ locale, namespace: "Admin.editOrder" });
  const { data: o } = await (await staffDb()).from("orders")
    .select("id, order_number, customer_name, status, payment_method, subtotal, delivery_fee, discount, loyalty_discount, total, updated_at, order_items(id, product_name_en, product_name_ar, variant_label, unit_price, quantity)")
    .eq("id", id).maybeSingle();
  if (!o) notFound();
  const open = canEditItems(o);
  const variants = open ? await sellableVariants(locale) : [];
  return (
    <>
      <Link prefetch={false} href={`/admin/orders/${o.id}`} className="text-sm underline underline-offset-4">← {t("back")}</Link>
      <h1 className="text-3xl font-bold">{t("title")} <bdi dir="ltr">{o.order_number}</bdi></h1>
      <p className="text-sm text-plum-500"><bdi>{o.customer_name}</bdi></p>
      {open ? (
        <OrderItemsEditor key={o.updated_at} variants={variants} order={{
          id: o.id, seen: o.updated_at, subtotal: Number(o.subtotal), deliveryFee: Number(o.delivery_fee), discount: Number(o.discount) + Number(o.loyalty_discount), total: Number(o.total),
          items: o.order_items.map((i) => ({ id: i.id, name: (locale === "ar" ? i.product_name_ar : null) ?? i.product_name_en, label: i.variant_label, unit: Number(i.unit_price), qty: i.quantity })),
        }} />
      ) : <p className="rounded-2xl bg-white p-6">{t("errors.locked")}</p>}
    </>
  );
}
