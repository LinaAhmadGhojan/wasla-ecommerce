import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoader } from "@/components/ui";
import { CatalogBrowser } from "@/components/store/CatalogBrowser";
import { ServiceTiles } from "@/components/store/Home";

export const metadata: Metadata = { title: "المتجر", description: "تصفّحي منتجات وصلة: فلاتر ذكية، بحث بالصورة، ومقارنة." };

export default function ShopPage() {
  return (
    <div className="wrap space-y-5 py-4 sm:py-6">
      <ServiceTiles active="store" />
      <Suspense fallback={<PageLoader />}><CatalogBrowser variant="shop" title="كل المنتجات" /></Suspense>
    </div>
  );
}
