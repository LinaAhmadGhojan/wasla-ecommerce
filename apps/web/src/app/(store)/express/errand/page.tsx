import type { Metadata } from "next";
import { ErrandView } from "@/components/store/Express";
export const metadata: Metadata = { title: "مشوار وشحن", description: "اطلبي مندوب لمشوار أو لاستلام/إرسال طرد بين المحافظات." };
export default function Page() { return <ErrandView />; }
