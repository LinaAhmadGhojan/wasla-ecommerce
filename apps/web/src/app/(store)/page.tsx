import type { Metadata } from "next";
import { HomePage } from "@/components/store/Home";

export const metadata: Metadata = {
  title: "وصلة | تسوقي بسهولة",
  description: "وصلة تجمع لك المتجر والتوصيل السريع والمتاجر العالمية في تجربة واحدة.",
};

export default function Page() {
  return <HomePage />;
}
