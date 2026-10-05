import type { Metadata } from "next";
import { ProductView } from "@/components/store/ProductView";
import { serverGet } from "@/lib/server";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const p = await serverGet(`/products/${id}`);
  if (!p) return { title: "منتج" };
  const desc = (p.description || p.name).slice(0, 160);
  return {
    title: p.name,
    description: desc,
    openGraph: { title: p.name, description: desc, images: p.image ? [p.image] : undefined, type: "website" },
  };
}

export default async function ProductPage({ params }: Props) {
  const { id } = await params;
  return <ProductView id={id} />;
}
