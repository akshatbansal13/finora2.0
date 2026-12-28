import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  // Pages that were replaced, so old bookmarks still work.
  redirects: async () => ["/dashboard", "/news"].map((source) => ({ source, destination: "/markets", permanent: false })),
};

export default nextConfig;
