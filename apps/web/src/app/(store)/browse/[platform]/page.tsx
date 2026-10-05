import { redirect } from "next/navigation";
import { BrowsePlatform } from "@/components/store/Browse";

export default async function Page({ params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  if (platform === "shein") redirect("/buy-from-anywhere?platform=shein");
  return <BrowsePlatform slug={platform} />;
}
