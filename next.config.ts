import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native module: must be loaded by Node at runtime, not bundled.
  serverExternalPackages: ["better-sqlite3"],
  // Pin the root so a stray lockfile in a parent folder is never picked up.
  turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
};

export default nextConfig;
