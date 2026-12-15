import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@autopilot/contracts"],
  poweredByHeader: false,
  async rewrites() {
    const target = process.env.API_PROXY_TARGET ?? "http://localhost:3001";
    return [{ source: "/api/:path*", destination: `${target}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
