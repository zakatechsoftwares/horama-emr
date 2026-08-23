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
};

export default nextConfig;
