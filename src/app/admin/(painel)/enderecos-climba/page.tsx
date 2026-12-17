import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { exigirUsuario } from "@/modules/auth";
import { painelEnderecos } from "@/modules/climba/repositorio";
import { ROTULO_TIPO, type TipoEndereco } from "@/modules/climba";
import { numero } from "@/lib/format";
import { Cabecalho, Card } from "@/ui/painel/ui";
import { ImportarSitemap, ListaEnderecos } from "./lista";

export const metadata: Metadata = { title: "Endereços da Climba" };

type Props = { searchParams: Promise<{ q?: string; tipo?: string; situacao?: string; p?: string }> };

const pct = (a: number, b: number) => (b ? `${Math.floor((a / b) * 100)}%` : "—");

export default async function EnderecosClimbaPage({ searchParams }: Props) {
  await connection();
  await exigirUsuario();
  const sp = await searchParams;
  const filtro = { q: sp.q?.slice(0, 120) ?? "", tipo: sp.tipo ?? "", situacao: sp.situacao ?? "", pagina: Math.max(1, Number(sp.p) || 1) };
  const r = await painelEnderecos(filtro);
  const c = r.contagem;
  return (
    <>
      <Cabecalho
        titulo="Endereços da Climba"
        kpis={[
          { icon: "link", rotulo: "Endereços antigos", valor: numero(c.total) },
          { icon: "check", rotulo: "301 definitivo", valor: `${numero(c.certo)} · ${pct(c.certo, c.total)}` },
          { icon: "alert", rotulo: "302 provisório", valor: numero(c.provisorio) },
          { icon: "doc", rotulo: "Página faltando", valor: numero(c.faltando) },
        ]}
        acoes={
          <Link href="/admin/enderecos-climba/produtos" className="inline-flex h-10 items-center rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink-2">
            Ligar produtos da loja antiga
          </Link>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <ListaEnderecos linhas={r.linhas.map((l) => ({ ...l, ultimoAcesso: l.ultimoAcesso?.toISOString() ?? null }))} filtro={filtro} total={r.total} pagina={r.pagina} paginas={r.paginas} />
        <div className="grid content-start gap-4">
          <ImportarSitemap vazio={c.total === 0} />
          <Card titulo="Cobertura">
            <ul className="space-y-2 text-sm">
              {Object.entries(r.porTipo).map(([t, v]) => (
                <li key={t} className="tile p-3">
                  <div className="flex justify-between font-medium">
                    <span>{ROTULO_TIPO[t as TipoEndereco] ?? t}</span>
                    <span className="tabular">
                      {numero(v.certo)} de {numero(v.total)}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" role="presentation">
                    <div className="h-full rounded-full bg-ok" style={{ width: pct(v.certo, v.total).replace("—", "0%") }} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">
              Definitivo = vai para o mesmo produto ou categoria (301, passa a posição no Google). Provisório = sem vínculo ainda: vai para a busca ou para a categoria-mãe (302). O vínculo exato chega com a exportação da Climba; até lá conta o endereço igual.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
