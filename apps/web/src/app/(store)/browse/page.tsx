import type { Metadata } from "next";
import { BrowseHub } from "@/components/store/Browse";
export const metadata: Metadata = { title: "تسوق عالمي", description: "تصفّحي SHEIN وTrendyol وTemu وNoon وAmazon داخل وصلة مع تسعير بالليرة السورية." };
export default function Page() { return <BrowseHub />; }
