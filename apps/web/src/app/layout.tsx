import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const plex = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-plex",
  display: "swap",
});

const TITLE = "وصلة | توصيل شي إن SHEIN لسوريا — دمشق والمحافظات";
const DESC =
  "وصلة Wasla: تسوق منتجات محلية وشي إن والمتاجر العالمية مع توصيل إلى سوريا — دمشق وحلب وحمص واللاذقية وطرطوس وباقي المحافظات. أسعار واضحة بالليرة وتتبع للشحنة.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3030"),
  title: { default: TITLE, template: "%s | وصلة" },
  description: DESC,
  keywords: ["وصلة", "Wasla", "شي إن سوريا", "SHEIN سوريا", "توصيل شي إن دمشق", "تسوق أونلاين سوريا", "طلباتي", "توصيل طعام دمشق"],
  icons: { icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/icons/apple-touch-icon.png" },
  manifest: "/manifest.webmanifest",
  openGraph: { title: TITLE, description: DESC, locale: "ar_SY", type: "website", siteName: "وصلة Wasla", images: ["/icons/icon-512.png"] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC },
  other: { "geo.region": "SY", "geo.placename": "Damascus, Syria" },
};

export const viewport: Viewport = {
  themeColor: "#0b7a8c",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" data-channel="store" className={plex.variable} suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
