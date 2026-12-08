import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { exigirPermissao } from "@/modules/auth";
import { lerVitrine, listarVersoes } from "@/modules/vitrine/armazenamento";
import { Icon } from "@/ui/icons";
import { Cabecalho, Card, Chip } from "@/ui/painel/ui";
import { VersoesVitrine } from "./versoes";

export const metadata: Metadata = { title: "Vitrine da loja" };

// datas das páginas (publicarEm/tirarEm) são horário local sem fuso, como o lojista digitou
const fmt = (s: string) => (s ? new Date(s).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "");
// instantes gravados pelo servidor (ISO com fuso): mostra no horário da loja
const quando = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");

/* Lista as páginas do site e abre o editor visual (tela cheia) para editar e ver na mesma tela. */
export default async function VitrinePage() {
  await connection();
  await exigirPermissao("marketing");
  const [a, versoes] = await Promise.all([lerVitrine(), listarVersoes()]);
  const pendente = JSON.stringify(a.rascunho) !== JSON.stringify(a.publicado);
  const paginas = Object.entries(a.rascunho.paginas);
  return (
    <>
      <Cabecalho
        titulo="Vitrine da loja"
        acoes={
          <Link href="/admin/editor" className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 font-semibold text-white">
            <Icon name="eye" className="size-4" /> Abrir editor visual
          </Link>
        }
      />
      <Card titulo="Páginas do site" ferramentas={pendente ? <Chip tom="warn">Rascunho com alterações não publicadas</Chip> : <Chip tom="ok">Tudo publicado{a.publicadoEm ? ` · ${quando(a.publicadoEm)}${a.publicadoPor ? ` por ${a.publicadoPor}` : ""}` : ""}</Chip>}>
        <ul className="divide-y divide-line">
          {paginas.map(([k, p]) => (
            <li key={k} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{p.nome}</span>
                <span className="text-sm text-muted">
                  {p.slug} · {p.blocos.length} blocos
                  {p.substituiInicial && p.publicarEm ? ` · vira a página inicial de ${fmt(p.publicarEm)} a ${fmt(p.tirarEm)}` : ""}
                </span>
              </span>
              {p.status === "publicada" ? <Chip tom="ok">Publicada</Chip> : p.status === "agendada" ? <Chip tom="warn">Agendada {fmt(p.publicarEm)}</Chip> : <Chip>Rascunho</Chip>}
              <a href={p.slug} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-full px-4 text-sm font-semibold ring-1 ring-line-2 hover:bg-snow">
                Ver na loja
              </a>
              <Link href={`/admin/editor?pagina=${k}`} className="inline-flex h-9 items-center rounded-full bg-ink px-4 text-sm font-semibold text-white">
                Editar
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-muted">Banners, menus, cores e fontes também ficam no editor visual: clique no que quiser mudar e veja na hora como fica no computador, tablet e celular.</p>
        {pendente && a.rascunhoPor && <p className="mt-1 text-sm text-muted">Última alteração no rascunho: {quando(a.rascunhoEm)} por {a.rascunhoPor}.</p>}
      </Card>
      <VersoesVitrine versoes={versoes} />
    </>
  );
}
