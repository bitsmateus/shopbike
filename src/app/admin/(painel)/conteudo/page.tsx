"use client";

import { useState } from "react";
import { Icon } from "@/ui/icons";
import { Abas, useAviso } from "@/ui/painel/controles";
import { Botao, Cabecalho, CampoPainel, Card, Chip, Vazio } from "@/ui/painel/ui";

const abas = ["Páginas", "Lojas e horários", "Blog", "Formulários recebidos"] as const;

/*
 * Conteúdo ainda não tem tabela: listas começam vazias.
 * TODO(roteiro): páginas, blog e formulários lendo o banco; as páginas da Climba entram na migração (Passo 28, docs/ROTEIRO.md).
 */
/** [título, url, situação, editada em] */
const paginas: [string, string, "Publicada" | "Rascunho", string][] = [];
/** [título, categoria, visitas (30d), situação] */
const posts: [string, string, string, "Publicado" | "Rascunho"][] = [];
/** [formulário, de, mensagem, quando, situação] */
const formularios: [string, string, string, string, "Novo" | "Lido" | "Respondido"][] = [];

export default function ConteudoPage() {
  const [aba, setAba] = useState<(typeof abas)[number]>("Páginas");
  const { avisar, aviso } = useAviso();
  return (
    <>
      <Cabecalho titulo="Conteúdo" />
      <div className="mb-4">
        <Abas abas={abas} ativa={aba} onChange={setAba} />
      </div>

      {aba === "Páginas" && (
        <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
          <Card titulo="Páginas institucionais" ferramentas={<Botao tom="ink"><Icon name="plus" className="size-4" /> Página</Botao>} className="overflow-hidden">
            {paginas.length === 0 && <Vazio icone="plus" titulo="Nenhuma página criada" texto="Crie as páginas institucionais (quem somos, políticas, como comprar)." />}
            <div className="-mx-5 overflow-x-auto">
              <table className="tabela min-w-[520px]">
                <tbody>
                  {paginas.map(([t, url, s, d]) => (
                    <tr key={t}>
                      <td>
                        <span className="block font-semibold">{t}</span>
                        <span className="text-xs text-muted">{url}</span>
                      </td>
                      <td>
                        <Chip tom={s === "Publicada" ? "ok" : "warn"}>{s}</Chip>
                      </td>
                      <td className="text-right text-xs text-muted">editada {d}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card titulo="Nova página">
            <CampoPainel label="Título" placeholder="Ex.: Política de trocas e devoluções" />
            <div className="mt-3 overflow-hidden rounded-xl bg-white ring-1 ring-black/10">
              <div className="flex flex-wrap gap-1 border-b border-black/5 p-1.5">
                {["B", "I", "H2", "• Lista", "Link", "Imagem"].map((b) => (
                  <button key={b} className="rounded-lg px-2.5 py-1 text-xs font-semibold hover:bg-snow">
                    {b}
                  </button>
                ))}
              </div>
              <textarea
                className="h-48 w-full resize-y p-3 text-sm outline-none"
                aria-label="Conteúdo"
                placeholder="Texto da página"
              />
            </div>
            <div className="mt-3 flex gap-2">
              <Botao tom="ink" onClick={() => avisar("Página publicada")}>
                Publicar
              </Botao>
              <Botao tom="ghost">Pré-visualizar</Botao>
            </div>
          </Card>
        </div>
      )}

      {aba === "Lojas e horários" && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card titulo="ShopBike Tubarão (matriz)" ferramentas={<Chip tom="ok">Retirada ativa</Chip>}>
            <div className="grid gap-3 sm:grid-cols-2">
              <CampoPainel label="Endereço" placeholder="Rua, número · bairro" className="sm:col-span-2" />
              <CampoPainel label="Cidade" defaultValue="Tubarão/SC" />
              <CampoPainel label="WhatsApp" placeholder="(00) 00000-0000" />
              <CampoPainel label="Seg a sex" defaultValue="8h às 18h" />
              <CampoPainel label="Sábado" defaultValue="8h às 12h" />
            </div>
            <p className="mt-3 text-xs text-muted">Endereço e telefone reais entram na migração.</p>
          </Card>
          <Card>
            <button className="grid h-full min-h-48 w-full place-items-center rounded-2xl border-2 border-dashed border-black/15 text-sm font-semibold text-muted hover:bg-white/60">
              <span>
                <Icon name="plus" className="mx-auto mb-1 size-5" />
                Adicionar loja ou ponto de retirada
              </span>
            </button>
          </Card>
        </div>
      )}

      {aba === "Blog" && (
        <Card titulo="Blog" ferramentas={<Botao tom="ink"><Icon name="plus" className="size-4" /> Post</Botao>} className="overflow-hidden">
          <p className="-mt-2 mb-3 text-sm text-muted">Hoje o blog está no WordPress. Migrar para cá ou manter: a confirmar com a loja.</p>
          <div className="-mx-5 overflow-x-auto">
            <table className="tabela min-w-[640px]">
              <thead>
                <tr>
                  <th>Post</th>
                  <th>Categoria</th>
                  <th>Visitas (30d)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {posts.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center text-muted">
                      Nenhum post publicado.
                    </td>
                  </tr>
                )}
                {posts.map(([t, c, v, s]) => (
                  <tr key={t}>
                    <td className="font-semibold">{t}</td>
                    <td>{c}</td>
                    <td className="tabular">{v}</td>
                    <td>
                      <Chip tom={s === "Publicado" ? "ok" : "warn"}>{s}</Chip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {aba === "Formulários recebidos" && (
        <Card titulo="Formulários do site" className="overflow-hidden">
          <div className="-mx-5 overflow-x-auto">
            <table className="tabela min-w-[720px]">
              <thead>
                <tr>
                  <th>Formulário</th>
                  <th>De</th>
                  <th>Mensagem</th>
                  <th>Quando</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {formularios.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center text-muted">
                      Nenhum formulário recebido.
                    </td>
                  </tr>
                )}
                {formularios.map(([f, de, m, q, s]) => (
                  <tr key={de}>
                    <td>
                      <Chip>{f}</Chip>
                    </td>
                    <td className="font-semibold">{de}</td>
                    <td className="max-w-[300px] truncate">{m}</td>
                    <td className="tabular">{q}</td>
                    <td>
                      <Chip tom={s === "Novo" ? "red" : s === "Respondido" ? "ok" : "neutro"}>{s}</Chip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {aviso}
    </>
  );
}
