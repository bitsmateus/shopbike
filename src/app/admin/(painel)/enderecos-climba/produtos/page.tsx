import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { numero } from "@/lib/format";
import { exigirUsuario } from "@/modules/auth";
import { painelConteudo, type FiltroConteudo } from "@/modules/climba/conteudo-repositorio";
import { Cabecalho } from "@/ui/painel/ui";
import { ProdutosLojaAntiga } from "./produtos";

export const metadata: Metadata = { title: "Produtos da loja antiga" };

type Props = { searchParams: Promise<{ q?: string; situacao?: string; p?: string }> };
const SITUACOES = ["provaveis", "escolher", "ligados", "sem_par", "erro"] as const;

export default async function ProdutosLojaAntigaPage({ searchParams }: Props) {
  await connection();
  await exigirUsuario();
  const sp = await searchParams;
  const situacao = (SITUACOES as readonly string[]).includes(sp.situacao ?? "") ? (sp.situacao as FiltroConteudo["situacao"]) : "";
  const filtro = { q: sp.q?.slice(0, 120) ?? "", situacao, pagina: Math.max(1, Number(sp.p) || 1) };
  const r = await painelConteudo(filtro);
  const c = r.resumo;
  return (
    <>
      <Cabecalho
        titulo="Produtos da loja antiga"
        kpis={[
          { icon: "doc", rotulo: "Páginas lidas", valor: `${numero(c.lidos)} de ${numero(c.enderecos)}` },
          { icon: "check", rotulo: "Ligadas a um produto", valor: numero(c.ligados) },
          { icon: "star", rotulo: "Sugestões prováveis", valor: numero(c.provaveis) },
          { icon: "alert", rotulo: "Para escolher", valor: numero(c.escolher) },
        ]}
        acoes={
          <Link href="/admin/enderecos-climba" className="inline-flex h-10 items-center rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-black/10 hover:bg-snow">
            Endereços da Climba
          </Link>
        }
      />
      <ProdutosLojaAntiga linhas={r.linhas} resumo={c} leitura={r.leitura} filtro={{ q: filtro.q, situacao: filtro.situacao ?? "", pagina: r.pagina }} total={r.total} sugeridas={r.sugeridas} paginas={r.paginas} />
    </>
  );
}
