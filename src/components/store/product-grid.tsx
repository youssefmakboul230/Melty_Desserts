import type { ProductView } from "@/server/catalog";
import { ProductCard } from "./product-card";
import { Reveal } from "./reveal";

export function ProductGrid({ products, locale, priorityCount = 0 }: { products: ProductView[]; locale: string; priorityCount?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
      {products.map((p, i) => (
        <li key={p.id}><Reveal delay={(i % 4) * 70}><ProductCard product={p} locale={locale} priority={i < priorityCount} /></Reveal></li>
      ))}
    </ul>
  );
}
