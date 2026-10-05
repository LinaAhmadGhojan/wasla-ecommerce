import type { Metadata } from "next";
import { ProfileView } from "@/components/store/Social";
export const metadata: Metadata = { title: "حسابي", robots: { index: false } };
export default function Page() { return <ProfileView />; }
