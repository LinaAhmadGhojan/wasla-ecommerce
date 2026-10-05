import { Header } from "@/components/store/Header";
import { BottomNav, CompareBar, Footer } from "@/components/store/Chrome";

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main id="main" className="min-h-[60vh]">{children}</main>
      <Footer />
      <CompareBar />
      <BottomNav />
    </>
  );
}
