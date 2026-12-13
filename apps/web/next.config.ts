import type { NextConfig } from "next";

// The browser always talks to the Next.js origin; `/api/*` and `/storage/*` are proxied to the FastAPI service,
// so there is no CORS, and tokens/uploads work the same in dev and behind a reverse proxy.
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8030";

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` },
      { source: "/storage/:path*", destination: `${API_ORIGIN}/storage/:path*` },
      // Laravel serves product photos from public/products/<id>/<color>/<file>
      { source: "/products/:id/:color/:file", destination: `${API_ORIGIN}/products/:id/:color/:file` },
    ];
  },
};

export default nextConfig;
