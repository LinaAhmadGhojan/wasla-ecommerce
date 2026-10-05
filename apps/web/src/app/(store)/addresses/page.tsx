import type { Metadata } from "next";
import { AddressesView } from "@/components/store/Account";
export const metadata: Metadata = { title: "عناويني", robots: { index: false } };
export default function Page() { return <AddressesView />; }
