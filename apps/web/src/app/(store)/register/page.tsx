import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForm } from "@/components/store/AuthForms";
import { PageLoader } from "@/components/ui";

export const metadata: Metadata = { title: "إنشاء حساب", robots: { index: false } };

export default function Page() {
  return <Suspense fallback={<PageLoader />}><RegisterForm /></Suspense>;
}
