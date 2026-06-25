import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@emr/shared"],
  output: "standalone",
  allowedDevOrigins: ["192.168.18.6", "192.168.18.7", "192.168.18.10", "192.168.18.14", "localhost"],
};

export default nextConfig;
