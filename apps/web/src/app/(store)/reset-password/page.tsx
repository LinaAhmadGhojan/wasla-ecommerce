import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetForm } from "@/components/store/AuthForms";
import { PageLoader } from "@/components/ui";

export const metadata: Metadata = { title: "تعيين كلمة مرور جديدة", robots: { index: false } };

export default function Page() {
  return <Suspense fallback={<PageLoader />}><ResetForm /></Suspense>;
}
