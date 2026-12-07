import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Build enxuto para o Docker do Easypanel: .next/standalone com server.js.
  output: "standalone",
  poweredByHeader: false,
};

export default nextConfig;
