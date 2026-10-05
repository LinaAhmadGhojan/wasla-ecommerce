import type { Metadata } from "next";
import { Suspense } from "react";
import { ExpressHome } from "@/components/store/Express";
export const metadata: Metadata = { title: "طلباتي — أكل وتوصيل", description: "اطلبي من مطاعم ومخابز وبقالة قريبة منك وتوصيل لباب البيت بالليرة السورية." };
export default function Page() { return <Suspense><ExpressHome /></Suspense>; }
