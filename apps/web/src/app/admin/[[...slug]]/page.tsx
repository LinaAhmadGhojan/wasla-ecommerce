import { AdminRouter } from "@/components/admin/Router";

export default async function Page({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params;
  return <AdminRouter slug={slug || []} />;
}
