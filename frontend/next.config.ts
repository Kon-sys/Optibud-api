import type { NextConfig } from "next";

const backend = process.env.BACKEND_ORIGIN ?? "http://127.0.0.1:8804";

const config: NextConfig = {
  poweredByHeader: false,
  output: process.env.OPTIBUD_STANDALONE === "1" ? "standalone" : undefined,
  experimental: { cpus: 2 },
  turbopack: { root: import.meta.dirname },
  outputFileTracingRoot: import.meta.dirname,
  async rewrites() {
    return [{ source: "/api/:path*", destination: backend + "/v1/:path*" }];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    }];
  },
};
export default config;
