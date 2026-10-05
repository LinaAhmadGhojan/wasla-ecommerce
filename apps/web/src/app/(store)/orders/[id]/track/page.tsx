import type { Metadata } from "next";
import { OrderTrack } from "@/components/store/OrderTrack";

export const metadata: Metadata = { title: "تتبّع الطلب", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderTrack id={id} />;
}
