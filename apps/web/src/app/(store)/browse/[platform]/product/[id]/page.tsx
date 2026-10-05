import { BrowseProduct } from "@/components/store/Browse";

export default async function Page({ params }: { params: Promise<{ platform: string; id: string }> }) {
  const { platform, id } = await params;
  return <BrowseProduct slug={platform} id={id} />;
}
