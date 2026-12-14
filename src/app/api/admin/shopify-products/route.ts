import { NextResponse } from "next/server";
import { buildShopifyProductsCsv } from "@/lib/shopify/products-csv";
import { AuthzError, requirePermission } from "@/server/auth";
import { loadCatalogForShopify } from "@/server/shopify/catalog-export";

export const dynamic = "force-dynamic";

/** Staff download: the current catalog as a Shopify product-import CSV (Shopify admin > Products > Import). */
export async function GET() {
  try {
    await requirePermission("catalog.view");
  } catch (e) {
    if (e instanceof AuthzError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  const csv = buildShopifyProductsCsv(await loadCatalogForShopify());
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="melty-shopify-products-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
