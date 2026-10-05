import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderConfirmation } from "@/components/store/Account";
import { PageLoader } from "@/components/ui";
export const metadata: Metadata = { title: "تم استلام طلبك", robots: { index: false } };
export default function Page() { return <Suspense fallback={<PageLoader />}><OrderConfirmation /></Suspense>; }
