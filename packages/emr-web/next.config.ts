import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@emr/shared"],
  output: "standalone",
  allowedDevOrigins: ["192.168.18.6", "192.168.18.7", "192.168.18.10", "192.168.18.14", "localhost"],
  // Lint runs as its own (non-blocking, for now) step in .github/workflows/ci.yml
  // against the ~700 pre-existing violations this repo has. Don't let next build
  // (used by Dockerfile.web / the deploy workflow) fail production builds on them too.
  eslint: {
    ignoreDuringBuilds: true,
  },
  // Zakatech EMR Cloud: no other site may show these pages inside a frame (clickjacking), and browsers
  // must not guess content types. Enterprise builds are unchanged.
  async headers() {
    if (process.env.NEXT_PUBLIC_CLOUD_MODE !== "on") return [];
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
      ],
    }];
  },
};

export default nextConfig;
