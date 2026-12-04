"use client";

import Link from "next/link";
import { reais } from "@/lib/format";
import { Icon, type IconName } from "@/ui/icons";
import { Gaveta } from "@/ui/painel/controles";
import { Chip } from "@/ui/painel/ui";
import type { FichaPedido } from "./detalhe";

type Props = {
  ficha: FichaPedido;
  etapa: string;
  etapas: string[];
  envio: string;
  rastreio?: string;
  obs?: string;
  erroMover: (para: string) => string | null;
  mover: (para: string) => void;
  copiar: (texto: string, rotulo: string) => void;
  /** Só quando o pedido tem nota e não é retirada na loja. */
  etiqueta?: { imprimir: () => void; baixar: () => void };
  fechar: () => void;
};

const dataHora = (iso: string) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", " às") : "—");

function Secao({ icone, titulo, children, acao }: { icone: IconName; titulo: string; children: React.ReactNode; acao?: React.ReactNode }) {
  return (
    <section className="rounded-[var(--radius-tile)] bg-snow p-4 ring-1 ring-line">
      <div className="mb-3 flex items-center gap-2">
        <Icon name={icone} className="size-4 text-muted" />
        <h3 className="text-sm font-bold">{titulo}</h3>
        {acao && <span className="ml-auto">{acao}</span>}
      </div>
      {children}
    </section>
  );
}

function Campo({ rotulo, valor, copiar }: { rotulo: string; valor: React.ReactNode; copiar?: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <dt className="shrink-0 text-muted">{rotulo}</dt>
      <dd className="flex min-w-0 items-center gap-1 text-right font-medium">
        <span className="break-words">{valor}</span>
        {copiar && (
          <button onClick={copiar} className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-white" aria-label={`Copiar ${rotulo.toLowerCase()}`} title="Copiar">
            <Icon name="copy" className="size-3.5" />
          </button>
        )}
      </dd>
    </div>
  );
}

/** Ficha do pedido na expedição: tudo o que a equipe precisa para separar, embalar e despachar. */
export function FichaExpedicao({ ficha: f, etapa, etapas, envio, rastreio, obs, erroMover, mover, copiar, etiqueta, fechar }: Props) {
  const c = f.cliente;
  const e = f.entrega;
  const enderecoCompleto = `${e.endereco}, ${e.bairro}, ${e.cidade}/${e.uf}, CEP ${e.cep}`;
  const subtotal = f.itens.reduce((s, i) => s + i.preco * i.qtd, 0);
  const whats = c.tel.replace(/\D/g, "");

  return (
    <Gaveta
      titulo={
        <span className="flex flex-wrap items-center gap-2">
          Pedido #{f.numero}
          <Chip tom="info">{etapa}</Chip>
        </span>
      }
      sub={
        <>
          {dataHora(f.data)} · {f.canal}
          {f.vendedor ? ` · vendedor ${f.vendedor}` : ""}
        </>
      }
      fechar={fechar}
      largura="max-w-[620px]"
      rodape={
        <>
          {whats && (
            <a href={`https://wa.me/55${whats}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold ring-1 ring-line-2 hover:bg-snow">
              <Icon name="whatsapp" className="size-4" /> WhatsApp do cliente
            </a>
          )}
          <Link href={`/admin/pedidos?pedido=${f.numero}`} className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink-2">
            Abrir pedido completo <Icon name="chevronRight" className="size-4" />
          </Link>
        </>
      }
    >
      <div className="space-y-3">
        {/* Mover pelo teclado (mesma regra do arrastar) */}
        <label className="flex flex-wrap items-center gap-2 rounded-[var(--radius-tile)] p-3 text-sm ring-1 ring-line">
          <span className="font-semibold">Etapa</span>
          <select
            value={etapa}
            onChange={(ev) => mover(ev.target.value)}
            className="h-9 flex-1 rounded-full bg-white px-3 font-semibold ring-1 ring-line-2 outline-none focus:ring-2 focus:ring-ink"
            aria-label="Mover para a etapa"
          >
            {etapas.map((x) => (
              <option key={x} value={x} disabled={x !== etapa && !!erroMover(x)}>
                {x}
                {x !== etapa && erroMover(x) ? " (falta a nota fiscal)" : ""}
              </option>
            ))}
          </select>
          <span className="w-full text-xs text-muted">Também dá para arrastar o card entre as colunas.</span>
        </label>

        {(obs || f.observacao) && (
          <p className="flex items-start gap-1.5 rounded-[var(--radius-tile)] bg-warn-50 px-3 py-2.5 text-sm font-semibold text-warn">
            <Icon name="info" className="mt-0.5 size-4 shrink-0" />
            {[obs, f.observacao].filter(Boolean).join(" · ")}
          </p>
        )}

        <Secao
          icone="user"
          titulo="Cliente"
          acao={
            c.perfilId ? (
              <Link href={`/admin/clientes/${c.perfilId}`} className="text-xs font-semibold underline-offset-4 hover:underline">
                Ver perfil completo
              </Link>
            ) : undefined
          }
        >
          <p className="text-lg leading-tight font-bold">{c.nome}</p>
          <div className="mt-1.5 mb-2 flex flex-wrap gap-1.5">
            <Chip>{c.grupo}</Chip>
            <Chip tom={c.marketing ? "ok" : "apagado"}>{c.marketing ? "Aceita marketing" : "Não aceita marketing"}</Chip>
          </div>
          <dl className="divide-y divide-line">
            <Campo rotulo={c.tipo === "PJ" ? "CNPJ" : "CPF"} valor={c.doc} />
            <Campo rotulo="E-mail" valor={c.email} copiar={c.email !== "—" ? () => copiar(c.email, "E-mail") : undefined} />
            <Campo rotulo="WhatsApp" valor={c.tel} copiar={c.tel !== "—" ? () => copiar(c.tel, "Telefone") : undefined} />
            <Campo rotulo="Cliente desde" valor={c.desde} />
            <Campo rotulo="Pedidos na loja" valor={`${c.pedidos} · ${reais(c.totalGasto)} no total`} />
          </dl>
        </Secao>

        <Secao icone="truck" titulo="Entrega">
          <dl className="divide-y divide-line">
            <Campo rotulo="Forma" valor={envio} />
            {envio === "Retirada na loja" ? (
              <Campo rotulo="Retira" valor={`${e.destinatario} (titular, com documento)`} />
            ) : (
              <>
                <Campo rotulo="Destinatário" valor={e.destinatario} />
                <Campo rotulo="Endereço" valor={e.endereco} copiar={() => copiar(enderecoCompleto, "Endereço")} />
                <Campo rotulo="Bairro" valor={e.bairro} />
                <Campo rotulo="Cidade" valor={`${e.cidade}/${e.uf}`} />
                <Campo rotulo="CEP" valor={e.cep} />
                {e.referencia && <Campo rotulo="Referência" valor={e.referencia} />}
              </>
            )}
            {rastreio && <Campo rotulo="Rastreio" valor={rastreio} copiar={() => copiar(rastreio, "Rastreio")} />}
          </dl>
          {etiqueta ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={etiqueta.imprimir} className="inline-flex h-9 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink-2">
                <Icon name="doc" className="size-4" /> Imprimir etiqueta
              </button>
              <button onClick={etiqueta.baixar} className="inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold ring-1 ring-line-2 hover:bg-snow">
                <Icon name="download" className="size-4" /> Baixar PDF
              </button>
            </div>
          ) : (
            <p className="mt-2 text-xs text-muted">{envio === "Retirada na loja" ? "Retirada na loja: sem etiqueta de envio." : "A etiqueta libera quando a Bruning emitir a nota fiscal."}</p>
          )}
        </Secao>

        <Secao icone="box" titulo={`Itens (${f.itens.reduce((s, i) => s + i.qtd, 0)})`}>
          <ul className="divide-y divide-line">
            {f.itens.map((i) => (
              <li key={i.sku} className="flex items-start gap-3 py-2 text-sm">
                <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-white px-1.5 text-xs font-bold ring-1 ring-line tabular">{i.qtd}×</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{i.nome}</span>
                  <span className="text-xs text-muted">SKU {i.sku}</span>
                </span>
                <span className="font-semibold tabular">{reais(i.preco * i.qtd)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-2 border-t border-line pt-2 text-sm tabular">
            <div className="flex justify-between py-0.5">
              <dt className="text-muted">Produtos</dt>
              <dd>{reais(subtotal)}</dd>
            </div>
            <div className="flex justify-between py-0.5">
              <dt className="text-muted">Frete</dt>
              <dd>{f.frete ? reais(f.frete) : "Grátis"}</dd>
            </div>
            <div className="flex justify-between py-0.5 text-base font-bold">
              <dt>Total pago</dt>
              <dd>{reais(f.total)}</dd>
            </div>
          </dl>
        </Secao>

        <Secao icone="card" titulo="Pagamento e nota fiscal">
          <dl className="divide-y divide-line">
            <Campo rotulo="Forma" valor={f.pagamento.parcelas > 1 ? `${f.pagamento.forma} em ${f.pagamento.parcelas}x` : f.pagamento.forma} />
            {f.pagamento.detalhe && <Campo rotulo="Detalhe" valor={f.pagamento.detalhe} />}
            <Campo rotulo="Nota fiscal" valor={f.nf ?? (etapa === "Separar" || etapa === "Aguardando NF" ? "Aguardando a Bruning" : "Emitida")} />
          </dl>
        </Secao>
      </div>
    </Gaveta>
  );
}
