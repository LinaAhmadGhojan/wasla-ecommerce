import { Suspense } from "react";
import { StorePage } from "@/components/store/Social";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense><StorePage id={id} /></Suspense>;
}
