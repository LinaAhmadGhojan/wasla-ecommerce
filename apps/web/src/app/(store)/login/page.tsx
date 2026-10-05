import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/store/AuthForms";
import { PageLoader } from "@/components/ui";

export const metadata: Metadata = { title: "تسجيل الدخول", robots: { index: false } };

export default function Page() {
  return <Suspense fallback={<PageLoader />}><LoginForm /></Suspense>;
}
