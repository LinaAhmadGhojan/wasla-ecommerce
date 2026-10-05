import type { Metadata } from "next";
import { CartView } from "@/components/store/CartView";
export const metadata: Metadata = { title: "السلة" };
export default function Page() { return <CartView />; }
