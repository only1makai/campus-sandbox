import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The content security policy is set per request, in middleware.ts.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
  experimental: {
    // Server actions default to a 1MB request body — a raw phone photo exceeds
    // that and is rejected before the action (and its try/catch) runs, which was
    // the avatar-upload crash. Client-side downscale keeps uploads well under
    // this, but the raised limit backstops the downscale-failure / HEIC path.
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
};

export default nextConfig;
