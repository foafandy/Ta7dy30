import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ["better-sqlite3", "sharp"],
  experimental: {
    serverActions: { bodySizeLimit: "60mb" },
  },
  outputFileTracingRoot: path.resolve(process.cwd()),
};

export default nextConfig;
