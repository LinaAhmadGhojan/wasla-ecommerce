import type { Metadata } from "next";
import { Suspense } from "react";
import { CompareView } from "@/components/store/Social";
export const metadata: Metadata = { title: "مقارنة المنتجات" };
export default function Page() { return <Suspense><CompareView /></Suspense>; }
