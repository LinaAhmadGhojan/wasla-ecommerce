import type { Metadata } from "next";
import { Invoice } from "@/components/store/Invoice";

export const metadata: Metadata = { title: "الفاتورة", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Invoice id={id} />;
}
