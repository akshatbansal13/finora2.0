import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Portfolios are now part of Overview.
  redirects: async () => [{ source: "/portfolio", destination: "/dashboard", permanent: false }],
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
};

export default nextConfig;
