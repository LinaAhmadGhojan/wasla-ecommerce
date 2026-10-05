import type { Metadata } from "next";
import { ExpressCheckout } from "@/components/store/Express";

export const metadata: Metadata = { title: "إتمام طلب الأطباق", robots: { index: false } };
export default function Page() { return <ExpressCheckout />; }
