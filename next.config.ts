import type { NextConfig } from "next";

/*
 * Cabeçalhos de segurança em todas as respostas (Passo 27).
 * HSTS sem includeSubDomains: outros subdomínios da loja podem não ter HTTPS. O navegador ignora HSTS em http.
 * CSP ainda não: GA4, Pixel, vídeos e a Rede (3DS) precisam de uma lista conferida na homologação.
 */
const CABECALHOS_SEGURANCA = [
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
];

const nextConfig: NextConfig = {
  // Build enxuto para o Docker do Easypanel: .next/standalone com server.js.
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: CABECALHOS_SEGURANCA }];
  },
  experimental: {
    // envio de fotos pelo painel (até 10 MB por foto + a moldura do formulário); o padrão é 1 MB
    serverActions: { bodySizeLimit: "11mb" },
    // o proxy.ts guarda o corpo da requisição na memória; sem isto, corta em 10 MB
    proxyClientMaxBodySize: "11mb",
  },
};

export default nextConfig;
