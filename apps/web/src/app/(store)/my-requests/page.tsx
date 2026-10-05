import type { Metadata } from "next";
import { MyRequests } from "@/components/store/MyRequests";
export const metadata: Metadata = { title: "متابعة الطلبات", robots: { index: false } };
export default function Page() { return <MyRequests />; }
