import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoader } from "@/components/ui";
import { CatalogBrowser } from "@/components/store/CatalogBrowser";

export const metadata: Metadata = { title: "المتجر", description: "تصفّحي منتجات وصلة: فلاتر ذكية، بحث بالصورة، ومقارنة." };

export default function ShopPage() {
  return (
    <div className="wrap py-5 sm:py-7">
      <Suspense fallback={<PageLoader />}><CatalogBrowser variant="shop" title="كل المنتجات" /></Suspense>
    </div>
  );
}
