import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { exigirPermissao } from "@/modules/auth";
import { formatarFone } from "@/modules/loja/dados";
import { obterDadosLoja } from "@/modules/loja/dados-repositorio";
import { lerVitrine } from "@/modules/vitrine/armazenamento";
import { situacaoInstitucionais, type SituacaoInstitucional } from "@/modules/vitrine/institucionais";
import { Icon } from "@/ui/icons";
import { Cabecalho, Card, Chip } from "@/ui/painel/ui";

export const metadata: Metadata = { title: "Conteúdo" };

const SITUACAO: Record<SituacaoInstitucional, { rotulo: string; tom: "ok" | "warn" | "neutro" | "info" }> = {
  no_ar: { rotulo: "No ar", tom: "ok" },
  so_rascunho: { rotulo: "Falta publicar", tom: "info" },
  fora_do_ar: { rotulo: "Fora do ar", tom: "neutro" },
  faltando: { rotulo: "Não criada", tom: "warn" },
};

const LINK = "inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-sm font-semibold text-ink hover:bg-snow";

/*
 * Conteúdo: as páginas institucionais (as 22 da loja antiga, Passo 28) e os dados das lojas.
 * Páginas são editadas no editor visual (Vitrine); dados da loja em Configurações. Esta tela mostra o que falta.
 * TODO(confirmar): textos jurídicos (privacidade, termos, trocas) revisados pela ShopBike antes da virada.
 */
export default async function ConteudoPage() {
  await connection();
  await exigirPermissao("marketing");
  const [vitrine, dados] = await Promise.all([lerVitrine(), obterDadosLoja()]);
  const paginas = situacaoInstitucionais(vitrine.rascunho, vitrine.publicado);
  const conta = (s: SituacaoInstitucional) => paginas.filter((p) => p.situacao === s).length;
  const loja: [string, string][] = [
    ["Endereço", dados.endereco],
    ["Horário", dados.horario],
    ["WhatsApp", dados.whatsapp ? formatarFone(dados.whatsapp) : ""],
    ["E-mail", dados.email],
  ];
  return (
    <>
      <Cabecalho
        titulo="Conteúdo"
        kpis={[
          { icon: "check", rotulo: "Páginas no ar", valor: `${conta("no_ar")} de ${paginas.length}` },
          { icon: "clock", rotulo: "Falta publicar", valor: String(conta("so_rascunho")) },
          { icon: "alert", rotulo: "Não criadas", valor: String(conta("faltando")) },
        ]}
        acoes={
          <Link href="/admin/editor" className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-5 font-semibold text-white">
            <Icon name="eye" className="size-4" /> Abrir editor visual
          </Link>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card titulo="Páginas institucionais" className="overflow-hidden">
          <p className="-mt-2 mb-3 text-sm text-muted">
            As páginas da loja antiga, com o mesmo endereço (o 301 da virada cai nelas). O texto é editado no editor visual e só muda na loja ao publicar.
            {conta("faltando") > 0 && " Para criar as que faltam: editor, aba Páginas, “Incluir páginas institucionais”."}
          </p>
          <div className="-mx-5 overflow-x-auto">
            <table className="tabela min-w-[560px]">
              <thead>
                <tr>
                  <th>Página</th>
                  <th>Situação</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {paginas.map((p) => (
                  <tr key={p.slug}>
                    <td>
                      <span className="block font-semibold">{p.nome}</span>
                      <span className="text-xs text-muted">{p.slug}</span>
                    </td>
                    <td>
                      <Chip tom={SITUACAO[p.situacao].tom}>{SITUACAO[p.situacao].rotulo}</Chip>
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {p.situacao === "no_ar" && (
                        <a href={p.slug} target="_blank" rel="noopener" className={LINK} aria-label={`Ver ${p.nome} na loja (abre em nova aba)`}>
                          Ver na loja
                        </a>
                      )}
                      {p.chave && (
                        <Link href={`/admin/editor?pagina=${encodeURIComponent(p.chave)}`} className={LINK} aria-label={`Editar ${p.nome}`}>
                          Editar <Icon name="chevronRight" className="size-3.5" />
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card titulo="Loja e horários" ferramentas={<Link href="/admin/configuracoes" className={LINK}>Editar <Icon name="chevronRight" className="size-3.5" /></Link>}>
          <dl className="grid gap-3 text-sm">
            {loja.map(([r, v]) => (
              <div key={r}>
                <dt className="text-muted">{r}</dt>
                <dd className="font-semibold">{v || <span className="font-normal text-faint">Não preenchido</span>}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs text-muted">Vêm de Configurações, aba Loja: aparecem no Google (dados da empresa) e no checkout.</p>
        </Card>
      </div>
    </>
  );
}
