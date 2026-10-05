import { ExpressOrderPage } from "@/components/store/Express";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExpressOrderPage id={id} />;
}
