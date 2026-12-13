import type { NextConfig } from "next";

// The browser always talks to the Next.js origin; `/api/*` and `/storage/*` are proxied to the FastAPI service,
// so there is no CORS, and tokens/uploads work the same in dev and behind a reverse proxy.
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8030";
// FastAPI listens on 8030; any other API_ORIGIN is the Laravel backend (or set API_BACKEND=laravel).
const LARAVEL = process.env.API_BACKEND === "laravel" || !/:8030\/?$/.test(API_ORIGIN);

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  async rewrites() {
    return {
      // Against Laravel, product photos live in Laravel's public/products/<id>/<color>/<file>.
      // This app has its own public/products (FastAPI demo photos), and Next answers 404 from there
      // before ordinary rewrites run, so the Laravel rule must come before the filesystem.
      beforeFiles: LARAVEL ? [{ source: "/products/:id/:color/:file", destination: `${API_ORIGIN}/products/:id/:color/:file` }] : [],
      afterFiles: [
        { source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` },
        { source: "/storage/:path*", destination: `${API_ORIGIN}/storage/:path*` },
      ],
      fallback: [],
    };
  },
};

export default nextConfig;
