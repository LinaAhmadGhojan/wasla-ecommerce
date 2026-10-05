import type { Metadata } from "next";
import { ReturnsList } from "@/components/store/Social";
export const metadata: Metadata = { title: "الإرجاع والاستبدال", robots: { index: false } };
export default function Page() { return <ReturnsList />; }
