import type { Metadata } from "next";
import { Suspense } from "react";
import { ForgotForm } from "@/components/store/AuthForms";
import { PageLoader } from "@/components/ui";

export const metadata: Metadata = { title: "نسيت كلمة المرور", robots: { index: false } };

export default function Page() {
  return <Suspense fallback={<PageLoader />}><ForgotForm /></Suspense>;
}
