import type { Metadata } from "next";
import { BuyAnywhere } from "@/components/store/Browse";

export const metadata: Metadata = { title: "اطلبي من أي موقع", description: "الصقي رابط منتج من SHEIN أو Amazon أو Noon أو Temu أو Trendyol واحصلي على سعر واضح بالليرة." };

export default async function Page({ searchParams }: { searchParams: Promise<{ platform?: string; url?: string }> }) {
  const sp = await searchParams;
  return <BuyAnywhere initialPlatform={sp.platform} initialUrl={sp.url} />;
}
