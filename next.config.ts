import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Build enxuto para o Docker do Easypanel: .next/standalone com server.js.
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    // envio de fotos pelo painel (até 10 MB por foto + a moldura do formulário); o padrão é 1 MB
    serverActions: { bodySizeLimit: "11mb" },
    // o proxy.ts guarda o corpo da requisição na memória; sem isto, corta em 10 MB
    proxyClientMaxBodySize: "11mb",
  },
};

export default nextConfig;
