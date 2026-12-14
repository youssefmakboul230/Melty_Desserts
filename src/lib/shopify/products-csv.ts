/**
 * Builds a Shopify product-import CSV (Products > Import) from the Melty catalog, so the Shopify store starts with
 * exactly the same products, sizes, prices, photos and Arabic names as the website and the ERP.
 *
 * - SKUs are copied unchanged: Shopify orders come back to /api/shopify/webhook with these SKUs, which is how each
 *   line is matched to the ERP variant (stock, reports, profit).
 * - Arabic name/description go to the metafields custom.name_ar / custom.description_ar; the theme shows them on /ar.
 * - Products without a price (0) are imported as Draft so nobody can buy them for free.
 * - Stock stays in the ERP (Inventory tracker left empty), so Shopify never blocks a sale on its own count.
 */

export type CatalogVariant = { sku: string; labelEn: string | null; labelAr: string | null; price: number; salePrice: number | null; weightGrams: number | null };
export type CatalogProduct = {
  slug: string;
  category: string | null;
  nameEn: string;
  nameAr: string | null;
  descriptionEn: string | null;
  descriptionAr: string | null;
  variants: CatalogVariant[];
  imageUrls: string[];
  tags?: string[];
};

/** Column order follows Shopify's current product CSV template. */
export const SHOPIFY_COLUMNS = [
  "Title", "URL handle", "Description", "Vendor", "Product category", "Type", "Tags", "Published on online store", "Status",
  "SKU", "Barcodes", "Option1 name", "Option1 value", "Price", "Compare-at price", "Cost per item", "Charge tax",
  "Inventory tracker", "Inventory quantity", "Continue selling when out of stock", "Weight value (grams)", "Weight unit for display",
  "Requires shipping", "Fulfillment service", "Product image URL", "Image position", "Image alt text", "Variant image URL",
  "Gift card", "SEO title", "SEO description", "Collection",
  "product.metafields.custom.name_ar", "product.metafields.custom.description_ar",
] as const;
type Col = (typeof SHOPIFY_COLUMNS)[number];
type Row = Partial<Record<Col, string>>;

/** Products whose customer writes which kinds they want (the theme shows a "Your mix" box for this tag). */
const CUSTOM_MIX = new Set(["mini-bar-mix-box", "melty-candy-mix"]);

const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const money = (n: number) => n.toFixed(2);
const html = (text: string | null) =>
  text ? text.split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")}</p>`).join("") : "";

export function productRows(p: CatalogProduct): Row[] {
  const priced = p.variants.length > 0 && p.variants.every((v) => v.price > 0);
  const multi = p.variants.length > 1;
  const tags = [p.category, ...(p.tags ?? []), CUSTOM_MIX.has(p.slug) ? "custom-mix" : null].filter(Boolean) as string[];
  const rows: Row[] = p.variants.map((v, i) => {
    const onSale = v.salePrice != null && v.salePrice < v.price;
    const row: Row = {
      "URL handle": p.slug,
      SKU: v.sku,
      "Option1 name": i === 0 ? (multi ? "Size" : "Title") : undefined,
      "Option1 value": multi ? (v.labelEn ?? v.sku) : "Default Title",
      Price: money(onSale ? v.salePrice! : v.price),
      "Compare-at price": onSale ? money(v.price) : "",
      "Charge tax": "FALSE",
      "Inventory tracker": "",
      "Continue selling when out of stock": "CONTINUE",
      "Weight value (grams)": v.weightGrams ? String(v.weightGrams) : "",
      "Weight unit for display": v.weightGrams ? "g" : "",
      "Requires shipping": "TRUE",
      "Fulfillment service": "manual",
    };
    if (i === 0) {
      Object.assign(row, {
        Title: p.nameEn,
        Description: html(p.descriptionEn),
        Vendor: "Melty Desserts",
        Type: p.category ?? "",
        Tags: tags.join(", "),
        "Published on online store": priced ? "TRUE" : "FALSE",
        Status: priced ? "Active" : "Draft",
        "Gift card": "FALSE",
        "SEO title": `${p.nameEn} | Melty Desserts`,
        "SEO description": (p.descriptionEn ?? "").slice(0, 160),
        Collection: p.category ? titleCase(p.category) : "",
        "product.metafields.custom.name_ar": p.nameAr ?? "",
        "product.metafields.custom.description_ar": p.descriptionAr ?? "",
      } satisfies Row);
    }
    return row;
  });
  // First image goes on the first row; the rest get rows of their own (handle + image only).
  p.imageUrls.forEach((url, n) => {
    const target = n < rows.length ? rows[n] : (rows[rows.length] = { "URL handle": p.slug });
    target["Product image URL"] = url;
    target["Image position"] = String(n + 1);
    target["Image alt text"] = p.nameEn;
  });
  return rows;
}

/** Category slug -> the collection title Shopify creates on import (its handle becomes the same slug). */
export function titleCase(slug: string) {
  const s = slug.replace(/-/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function buildShopifyProductsCsv(products: CatalogProduct[]): string {
  const lines = [SHOPIFY_COLUMNS.map(esc).join(",")];
  for (const p of products) for (const r of productRows(p)) lines.push(SHOPIFY_COLUMNS.map((c) => esc(r[c] ?? "")).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n"; // BOM: Excel and Shopify read the Arabic text as UTF-8
}
