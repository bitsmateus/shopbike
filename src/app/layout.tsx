import type { Metadata, Viewport } from "next";
import "@fontsource-variable/urbanist";
import "./globals.css";
import { lojaIndexavel } from "@/modules/loja/seo";

const metadata: Metadata = {
  title: {
    default: "ShopBike | Bikes e acessórios em Tubarão/SC",
    template: "%s | ShopBike",
  },
  description:
    "Bicicletas, peças, acessórios e vestuário. Specialized, Oggi, Caloi, Shimano e Sram. Em até 21x no cartão e 10% off no Pix.",
};

/* metadataBase: links absolutos (Open Graph, canônico). Fora do Google até a virada (LOJA_INDEXAVEL). */
export async function generateMetadata(): Promise<Metadata> {
  return {
    ...metadata,
    metadataBase: new URL(process.env.APP_URL || "http://localhost:3000"),
    robots: lojaIndexavel() ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body suppressHydrationWarning className="antialiased">{children}</body>
    </html>
  );
}
