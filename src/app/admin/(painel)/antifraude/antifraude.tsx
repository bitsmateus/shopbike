"use client";

/*
 * Antifraude (Passos 20 e 21): fila com nota, motivos, dados ligados e decisões (aprovar, pedir
 * documento, recusar, recusar e bloquear); regras e faixas; lista de bloqueio; chargebacks; relatório.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";
import type { StatusPedido as RotuloStatus } from "@/mock/operacao";
import { cn, reais } from "@/lib/format";
import * as acoes from "@/modules/antifraude/acoes-painel";
import { calcularNota, configValida, REGRAS_PENDENTES, ROTULO_FAIXA, type ConfigRisco, type Faixa, type RegraRisco } from "@/modules/antifraude/nota";
import type { BloqueioLista, ChargebackLista, DocumentoDoPedido, ItemFila, RelatorioAntifraude, RiscoDoPedido } from "@/modules/antifraude/repositorio";
import { ROTULO_ACAO_FEITA, ROTULO_STATUS_DOCUMENTO } from "@/modules/antifraude/decisao";
import { EXEMPLO_DADO, ROTULO_DADO, TIPOS_DADO, type TipoDado } from "@/modules/antifraude/vinculos";
import { ROTULO_FORMA, ROTULO_STATUS, type FormaPagamento, type StatusPedido } from "@/modules/pedidos";
import { Icon } from "@/ui/icons";
import { Abas, Interruptor, useAviso } from "@/ui/painel/controles";
import { Botao, Card, Chip, NotaRisco, plural, RiscoNumero, StatusChip, Vazio } from "@/ui/painel/ui";
import { Chargebacks } from "./chargebacks";
import { CartaoDocumentos, PainelDecisao } from "./decisao";
import { Relatorio } from "./relatorio";

const abas = ["Fila de revisão", "Regras", "Lista de bloqueio", "Chargebacks", "Relatório"] as const;
type Aba = (typeof abas)[number];

const dataHora = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const data = (d: Date | string) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const chip = (s: string) => <StatusChip status={ROTULO_STATUS[s as StatusPedido] as RotuloStatus} />;
const ROTULO_MOMENTO: Record<string, string> = { checkout: "No checkout", pagamento: "No pagamento", regras: "Regras mudaram", bloqueio: "Lista de bloqueio mudou" };
/** Situação do documento na lista da fila. */
const CHIP_DOCUMENTO: Record<string, { texto: string; tom: "warn" | "ok" | "neutro" | "red" }> = {
  pendente: { texto: "Aguardando documento", tom: "neutro" },
  enviado: { texto: "Documento recebido", tom: "warn" },
};

type Props = {
  fila: ItemFila[];
  regras: RegraRisco[];
  config: ConfigRisco;
  bloqueios: BloqueioLista[];
  chargebacks: ChargebackLista[];
  relatorio: RelatorioAntifraude;
  podeRegras: boolean;
  inicial?: string;
};

export function Antifraude({ fila, regras, config, bloqueios, chargebacks, relatorio, podeRegras, inicial }: Props) {
  const [aba, setAba] = useState<Aba>("Fila de revisão");
  return (
    <>
      <div className="mb-3">
        <Abas abas={abas} ativa={aba} onChange={setAba} contagem={{ "Fila de revisão": fila.filter((f) => f.status !== "bloqueado").length }} />
      </div>
      {aba === "Fila de revisão" && <Fila fila={fila} inicial={inicial} />}
      {aba === "Regras" && <Regras regras={regras} config={config} pode={podeRegras} />}
      {aba === "Lista de bloqueio" && <Bloqueio lista={bloqueios} podeRemover={podeRegras} />}
      {aba === "Chargebacks" && <Chargebacks lista={chargebacks} />}
      {aba === "Relatório" && <Relatorio r={relatorio} />}
    </>
  );
}

/* ================================================================ fila */

function Fila({ fila, inicial }: { fila: ItemFila[]; inicial?: string }) {
  const [sel, setSel] = useState<string | undefined>(() => fila.find((f) => String(f.numero) === inicial)?.id ?? fila[0]?.id);
  const grupos: { titulo: string; dica: string; itens: ItemFila[] }[] = [
    { titulo: "Pagos e retidos", dica: "esperando decisão", itens: fila.filter((f) => f.status === "em_analise") },
    { titulo: "Aguardando pagamento", dica: "nota alta antes de pagar", itens: fila.filter((f) => f.status === "aguardando_pagamento") },
    { titulo: "Barrados (30 dias)", dica: "não viraram pedido pago", itens: fila.filter((f) => f.status === "bloqueado") },
  ];
  const atual = fila.find((f) => f.id === sel);
  if (!fila.length)
    return (
      <Card>
        <Vazio titulo="Nenhum pedido para revisar" texto="Pedidos com nota de revisão ou bloqueio aparecem aqui, o mais antigo primeiro." />
      </Card>
    );
  return (
    <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
      <div className="space-y-3">
        {grupos
          .filter((g) => g.itens.length)
          .map((g) => (
            <Card key={g.titulo} titulo={g.titulo} ferramentas={<span className="text-xs text-muted">{g.dica}</span>}>
              <ul className="space-y-2">
                {g.itens.map((x) => (
                  <li key={x.id}>
                    <button
                      onClick={() => setSel(x.id)}
                      aria-current={sel === x.id}
                      className={cn("flex w-full items-center gap-3 rounded-2xl p-3 text-left ring-1 transition", sel === x.id ? "bg-white ring-ink" : "ring-black/5 hover:bg-white/70")}
                    >
                      {x.nota !== null && <NotaRisco nota={x.nota} faixa={(x.faixa ?? "aprova") as Faixa} rotulo={false} />}
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">
                          #{x.numero} · {x.nome}
                        </span>
                        <span className="block text-xs text-muted">
                          {reais(x.totalCentavos)} · {ROTULO_FORMA[x.formaPagamento as FormaPagamento]} · {dataHora(x.criadoEm)}
                        </span>
                        {(x.documento && CHIP_DOCUMENTO[x.documento]) || x.ultimaDecisao === "recusar_bloquear" || (x.liberadoAte !== null && x.status === "aguardando_pagamento") ? (
                          <span className="mt-1 flex flex-wrap gap-1">
                            {x.documento && CHIP_DOCUMENTO[x.documento] && <Chip tom={CHIP_DOCUMENTO[x.documento].tom}>{CHIP_DOCUMENTO[x.documento].texto}</Chip>}
                            {x.ultimaDecisao === "recusar_bloquear" && <Chip tom="red">Dados bloqueados</Chip>}
                            {x.liberadoAte !== null && x.status === "aguardando_pagamento" && <Chip tom="ok">Já aprovado</Chip>}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
      </div>
      {atual ? (
        <DetalheRisco key={atual.id} item={atual} />
      ) : (
        sel && (
          <Card>
            <Vazio titulo="Decisão salva" texto="Este pedido saiu da fila. Ele continua em Pedidos, com o histórico e a decisão." />
          </Card>
        )
      )}
    </div>
  );
}

function DetalheRisco({ item }: { item: ItemFila }) {
  const [r, setR] = useState<RiscoDoPedido | null>(null);
  const [docs, setDocs] = useState<DocumentoDoPedido[]>([]);
  const [erro, setErro] = useState("");
  const [bloquear, setBloquear] = useState<{ tipo: TipoDado; valor: string; rotulo: string } | null>(null);
  const router = useRouter();
  const { avisar, aviso } = useAviso();
  const carregar = () =>
    Promise.all([acoes.verRisco(item.id), acoes.verDocumentos(item.id)])
      .then(([x, d]) => {
        setR(x);
        setDocs(d);
      })
      .catch(() => setErro("Não foi possível carregar a análise."));
  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  if (erro) return <Card>{erro}</Card>;
  if (!r) return <Card>Carregando…</Card>;
  const ultima = r.analises[0];
  return (
    <div className="space-y-4">
      <Card
        titulo={`Pedido #${item.numero}`}
        ferramentas={
          <Link href={`/admin/pedidos?q=${item.numero}&pedido=${item.numero}`} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ring-1 ring-black/10 hover:bg-white">
            Ver pedido <Icon name="chevronRight" className="size-4" />
          </Link>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          {r.nota !== null && <NotaRisco nota={r.nota} faixa={r.faixa ?? "aprova"} grande />}
          <div className="text-sm">
            <div className="font-semibold">{item.nome}</div>
            <div className="text-muted">
              {reais(item.totalCentavos)} · {ROTULO_FORMA[item.formaPagamento as FormaPagamento]} · {dataHora(item.criadoEm)}
            </div>
          </div>
          <span className="ml-auto">{chip(item.status)}</span>
        </div>
        <h3 className="mt-5 mb-2 text-sm font-bold">Por que esta nota</h3>
        {ultima && ultima.motivos.length ? (
          <ul className="divide-y divide-line rounded-2xl bg-white/60 ring-1 ring-black/5">
            {ultima.motivos.map((m) => (
              <li key={m.codigo} className="flex items-start gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  {m.descricao}
                  {m.detalhe && <span className="block text-xs text-muted">{m.detalhe}</span>}
                </span>
                <span className={cn("font-semibold tabular", m.peso < 0 ? "text-ok" : "text-ink")}>{m.peso > 0 ? `+${m.peso}` : m.peso}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Nenhuma regra pontuou: ficou só a base.</p>
        )}
        {item.ultimaDecisao && (
          <p className="mt-4 text-xs text-muted">
            Última decisão: {ROTULO_ACAO_FEITA[item.ultimaDecisao].toLowerCase()}
            {item.documento && ` · documento: ${ROTULO_STATUS_DOCUMENTO[item.documento].toLowerCase()}`}
          </p>
        )}
        <PainelDecisao
          item={item}
          feito={(m) => {
            avisar(m);
            carregar();
            router.refresh();
          }}
        />
      </Card>

      <CartaoDocumentos documentos={docs} />

      <Card titulo="Dados ligados">
        <ul className="space-y-2">
          {r.dados.map((d) => (
            <li key={`${d.tipo}:${d.valor}`} className="rounded-2xl p-3 ring-1 ring-black/5">
              <div className="flex flex-wrap items-center gap-2">
                <Chip>{ROTULO_DADO[d.tipo]}</Chip>
                <span className="text-sm font-medium break-all">{d.rotulo}</span>
                {d.bloqueio ? (
                  <Chip tom="red">Na lista de bloqueio</Chip>
                ) : (
                  <button onClick={() => setBloquear({ tipo: d.tipo, valor: d.valor, rotulo: d.rotulo })} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold hover:bg-white">
                    <Icon name="ban" className="size-4" /> Bloquear
                  </button>
                )}
              </div>
              {d.bloqueio && (
                <p className="mt-1 text-xs text-muted">
                  {d.bloqueio.motivo} · por {d.bloqueio.quem ?? "sistema"} em {data(d.bloqueio.criadoEm)}
                </p>
              )}
              {d.totalPedidos > 0 ? (
                <div className="mt-2 text-xs text-muted">
                  Em {plural(d.totalPedidos, "outro pedido", "outros pedidos")}
                  {d.outrosDocumentos > 0 && <strong className="text-danger"> · {plural(d.outrosDocumentos, "outro CPF/CNPJ", "outros CPFs/CNPJs")}</strong>}:{" "}
                  {d.pedidos.map((o, i) => (
                    <span key={o.id}>
                      {i > 0 && ", "}
                      <Link href={`/admin/pedidos?q=${o.numero}&pedido=${o.numero}`} className="font-semibold text-ink underline-offset-2 hover:underline">
                        #{o.numero}
                      </Link>{" "}
                      ({ROTULO_STATUS[o.status].toLowerCase()}
                      {o.mesmoDocumento ? "" : `, ${o.nome}`})
                    </span>
                  ))}
                  {d.totalPedidos > d.pedidos.length && " …"}
                </div>
              ) : (
                <p className="mt-1 text-xs text-faint">Não aparece em outro pedido.</p>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card titulo="Histórico da nota">
        <ul className="space-y-1.5 text-sm">
          {r.analises.map((a, i) => (
            <li key={i} className="flex items-center gap-3">
              <span className="w-24 text-muted tabular">{dataHora(a.criadoEm)}</span>
              <RiscoNumero nota={a.nota} faixa={a.faixa as Faixa} />
              <span className="flex-1">{ROTULO_MOMENTO[a.momento] ?? a.momento}</span>
              <span className="text-xs text-muted">{a.quem}</span>
            </li>
          ))}
        </ul>
      </Card>

      {bloquear && (
        <BloquearDado
          tipo={bloquear.tipo}
          valor={bloquear.valor}
          rotulo={bloquear.rotulo}
          pedidoId={item.id}
          fechar={() => setBloquear(null)}
          feito={(msg) => {
            setBloquear(null);
            avisar(msg);
            carregar();
            router.refresh();
          }}
        />
      )}
      {aviso}
    </div>
  );
}

/** Confirma a inclusão de um dado do pedido na lista, com motivo. */
function BloquearDado({ tipo, valor, rotulo, pedidoId, fechar, feito }: { tipo: TipoDado; valor: string; rotulo: string; pedidoId: string; fechar: () => void; feito: (msg: string) => void }) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();
  const enviar = () =>
    iniciar(async () => {
      const r = await acoes.bloquearDado({ tipo, valor, motivo, pedidoId });
      if (!r.ok) return setErro(r.erro);
      feito(efeitoTexto(`${ROTULO_DADO[tipo]} bloqueado`, r));
    });
  return (
    <div role="dialog" aria-modal="true" aria-label={`Bloquear ${ROTULO_DADO[tipo]}`} className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onKeyDown={(e) => e.key === "Escape" && fechar()}>
      <div className="w-full max-w-md rounded-[22px] bg-white p-5 shadow-xl">
        <h2 className="text-lg font-bold">Bloquear {ROTULO_DADO[tipo].toLowerCase()}</h2>
        <p className="mt-1 text-sm text-muted break-all">{rotulo}</p>
        <label className="mt-4 block text-sm font-semibold" htmlFor="motivo-bloqueio">
          Motivo
        </label>
        <input id="motivo-bloqueio" autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200} placeholder="Ex.: telefone usado no golpe de novembro" className="campo mt-1 h-11 w-full rounded-xl px-3 text-sm" />
        <p className="mt-2 text-xs text-muted">Todo pedido ligado a este dado que ainda não saiu tem a nota refeita. Quem ainda não pagou e cair em bloqueio é barrado na hora.</p>
        {erro && <p className="mt-2 text-sm text-danger" role="alert">{erro}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Botao tom="ghost" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao tom="perigo" onClick={enviar} disabled={ocupado}>
            <Icon name="ban" className="size-4" /> Bloquear
          </Botao>
        </div>
      </div>
    </div>
  );
}

const efeitoTexto = (inicio: string, r: { reavaliados: number; barrados: number }) =>
  `${inicio}. ${r.reavaliados ? `${plural(r.reavaliados, "pedido ligado teve", "pedidos ligados tiveram")} a nota refeita${r.barrados ? `; ${plural(r.barrados, "foi barrado", "foram barrados")}` : ""}.` : "Nenhum pedido em aberto ligado."} Registrado na auditoria.`;

/* ================================================================ regras */

function Regras({ regras: inicial, config: cfgInicial, pode }: { regras: RegraRisco[]; config: ConfigRisco; pode: boolean }) {
  const [regras, setRegras] = useState(inicial);
  const [cfg, setCfg] = useState(cfgInicial);
  const [erro, setErro] = useState("");
  const [ocupado, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();
  const router = useRouter();
  const mudou = JSON.stringify(regras) !== JSON.stringify(inicial) || JSON.stringify(cfg) !== JSON.stringify(cfgInicial);
  const pesoInvalido = (p: number) => !Number.isInteger(p) || Math.abs(p) > 100;
  const erroCfg = configValida(cfg);
  const invalido = !!erroCfg || regras.some((r) => pesoInvalido(r.peso) || (r.parametro != null && (!Number.isInteger(r.parametro) || r.parametro < 0)));
  const mudar = (codigo: string, m: Partial<RegraRisco>) => setRegras((rs) => rs.map((r) => (r.codigo === codigo ? { ...r, ...m } : r)));

  // exemplo: o que a nota viraria para combinações comuns
  const exemplos = useMemo(
    () =>
      [
        { nome: "E-mail não lembra o nome", sinais: ["email_nome_diferente"] },
        { nome: "Primeira compra alta + endereço de outro CPF", sinais: ["primeira_compra_alta", "endereco_compartilhado"] },
        { nome: "E-mail descartável com cara de gerado", sinais: ["email_descartavel", "email_gerado", "email_nome_diferente"] },
        { nome: "Dado na lista de bloqueio", sinais: ["lista_bloqueio"] },
        { nome: "Cliente antigo sem problema", sinais: ["cliente_recorrente"] },
      ].map((e) => ({ ...e, r: calcularNota(e.sinais, regras, erroCfg ? cfgInicial : cfg) })),
    [regras, cfg, cfgInicial, erroCfg],
  );

  const salvar = () =>
    iniciar(async () => {
      setErro("");
      const r = await acoes.salvarRegrasRisco({ regras: regras.map(({ codigo, peso, ativa, parametro }) => ({ codigo, peso, ativa, parametro: parametro ?? null })), config: cfg });
      if (!r.ok) return setErro(r.erro);
      avisar(r.recalculados ? `Regras salvas. ${plural(r.recalculados, "nota recalculada", "notas recalculadas")} nos pedidos em aberto.` : "Regras salvas. Registrado na auditoria.");
      router.refresh();
    });

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_400px]">
      <Card
        titulo="Regras e pesos"
        ferramentas={
          pode &&
          mudou && (
            <>
              <Botao
                tom="ghost"
                tamanho="card"
                onClick={() => {
                  setRegras(inicial);
                  setCfg(cfgInicial);
                }}
              >
                Desfazer
              </Botao>
              <Botao tamanho="card" onClick={salvar} disabled={ocupado || invalido}>
                Salvar e recalcular
              </Botao>
            </>
          )
        }
      >
        <p className="-mt-2 mb-4 text-sm text-muted">
          Base de {cfg.base} pontos, nota de 0 a 100. Mudar um peso ou desligar uma regra refaz a nota dos pedidos que ainda não saíram. Cada alteração fica na auditoria.
          {!pode && " Você pode ver, mas não alterar (permissão “Regras do antifraude”)."}
        </p>
        {erro && (
          <p className="mb-3 text-sm text-danger" role="alert">
            {erro}
          </p>
        )}
        <ul className="divide-y divide-line">
          {regras.map((r) => {
            const pendente = REGRAS_PENDENTES[r.codigo];
            return (
              <li key={r.codigo} className="flex flex-wrap items-center gap-3 py-3">
                <Interruptor ligado={r.ativa} onChange={(v) => pode && mudar(r.codigo, { ativa: v })} rotulo={`Ativar regra: ${r.descricao}`} />
                <span className="min-w-[200px] flex-1 text-sm">
                  <span className={cn(!r.ativa && "text-faint line-through")}>{r.descricao}</span>
                  {pendente && <span className="block text-xs text-muted">{pendente}</span>}
                </span>
                {r.parametro !== undefined && (
                  <label className="flex items-center gap-1 text-sm text-muted">
                    acima de R$
                    <input
                      type="number"
                      min={0}
                      step={100}
                      disabled={!pode}
                      value={(r.parametro ?? 0) / 100}
                      onChange={(e) => mudar(r.codigo, { parametro: Math.round(Number(e.target.value) * 100) })}
                      aria-label={`Valor da regra: ${r.descricao}`}
                      className="campo h-9 w-24 rounded-lg text-center text-sm font-semibold tabular text-ink"
                    />
                  </label>
                )}
                <label className="flex items-center gap-1">
                  <span className="sr-only">Peso de {r.descricao}</span>
                  <input
                    type="number"
                    min={-100}
                    max={100}
                    disabled={!pode}
                    value={Number.isNaN(r.peso) ? "" : r.peso}
                    onChange={(e) => mudar(r.codigo, { peso: e.target.value === "" ? NaN : Number(e.target.value) })}
                    aria-invalid={pesoInvalido(r.peso)}
                    className={cn("campo h-9 w-16 rounded-lg text-center text-sm font-semibold tabular", pesoInvalido(r.peso) ? "border-danger text-danger" : "text-ink")}
                  />
                </label>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-muted">Regra nova (ex.: o padrão do último golpe) precisa de código para detectar: entra no Passo 21, com o relato da loja.</p>
      </Card>
      <div className="space-y-4">
        <Card titulo="Faixas">
          <div className="flex h-1.5 overflow-hidden rounded-full">
            <span className="bg-ok" style={{ width: `${cfg.aprova + 1}%` }} />
            <span className="bg-warn-400" style={{ width: `${Math.max(0, cfg.revisao - cfg.aprova)}%` }} />
            <span className="bg-danger flex-1" />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
            <CampoNumero rotulo="Base" valor={cfg.base} onChange={(v) => setCfg({ ...cfg, base: v })} desligado={!pode} />
            <CampoNumero rotulo="Aprova até" valor={cfg.aprova} onChange={(v) => setCfg({ ...cfg, aprova: v })} desligado={!pode} />
            <CampoNumero rotulo="Revisão até" valor={cfg.revisao} onChange={(v) => setCfg({ ...cfg, revisao: v })} desligado={!pode} />
          </div>
          <p className="mt-3 text-xs text-muted">
            0 a {cfg.aprova}: aprova sozinho · {cfg.aprova + 1} a {cfg.revisao}: revisão · {cfg.revisao + 1} ou mais: bloqueia.
          </p>
          {erroCfg && (
            <p className="mt-2 text-sm text-danger" role="alert">
              {erroCfg}
            </p>
          )}
        </Card>
        <Card titulo="Como fica a nota">
          <ul className="space-y-2">
            {exemplos.map((e) => (
              <li key={e.nome} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1">{e.nome}</span>
                <RiscoNumero nota={e.r.nota} faixa={e.r.faixa} />
                <span className="w-16 text-right text-xs text-muted">{ROTULO_FAIXA[e.r.faixa]}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {aviso}
    </div>
  );
}

function CampoNumero({ rotulo, valor, onChange, desligado }: { rotulo: string; valor: number; onChange: (v: number) => void; desligado?: boolean }) {
  return (
    <label className="block">
      <span className="text-xs text-muted">{rotulo}</span>
      <input type="number" disabled={desligado} value={Number.isNaN(valor) ? "" : valor} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} className="campo mt-1 h-10 w-full rounded-xl px-3 text-sm font-semibold tabular" />
    </label>
  );
}

/* ================================================================ lista de bloqueio */

function Bloqueio({ lista, podeRemover }: { lista: BloqueioLista[]; podeRemover: boolean }) {
  const [tipo, setTipo] = useState<TipoDado>("documento");
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState("");
  const [remover, setRemover] = useState<BloqueioLista | null>(null);
  const [ocupado, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();
  const router = useRouter();
  const b = busca.trim().toLowerCase();
  const visiveis = b ? lista.filter((l) => l.rotulo.toLowerCase().includes(b) || l.motivo.toLowerCase().includes(b) || l.valor.includes(b.replace(/\D/g, "") || b)) : lista;

  const incluir = () =>
    iniciar(async () => {
      setErro("");
      const r = await acoes.bloquearDado({ tipo, valor, motivo });
      if (!r.ok) return setErro(r.erro);
      setValor("");
      setMotivo("");
      avisar(efeitoTexto(`${ROTULO_DADO[tipo]} incluído na lista`, r));
      router.refresh();
    });
  const tirar = (item: BloqueioLista) =>
    iniciar(async () => {
      const r = await acoes.desbloquearDado(item.id);
      setRemover(null);
      if (!r.ok) return avisar(r.erro);
      avisar(`${ROTULO_DADO[item.tipo]} tirado da lista. Pedido já barrado continua barrado. Registrado na auditoria.`);
      router.refresh();
    });

  return (
    <Card titulo="Lista de bloqueio" className="overflow-hidden" ferramentas={<span className="text-sm text-muted">{plural(lista.length, "item", "itens")}</span>}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          incluir();
        }}
        className="mb-2 flex flex-wrap gap-2"
      >
        <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoDado)} className="campo h-11 rounded-xl px-3 text-sm" aria-label="Tipo de dado">
          {TIPOS_DADO.map((t) => (
            <option key={t} value={t}>
              {ROTULO_DADO[t]}
            </option>
          ))}
        </select>
        <input value={valor} onChange={(e) => setValor(e.target.value)} placeholder={EXEMPLO_DADO[tipo]} className="campo h-11 min-w-[220px] flex-1 rounded-xl px-3 text-sm" aria-label="Dado a bloquear" />
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo" maxLength={200} className="campo h-11 min-w-[200px] flex-1 rounded-xl px-3 text-sm" aria-label="Motivo do bloqueio" />
        <Botao disabled={ocupado}>
          <Icon name="ban" className="size-4" /> Bloquear
        </Botao>
      </form>
      {erro && (
        <p className="mb-2 text-sm text-danger" role="alert">
          {erro}
        </p>
      )}
      <p className="mb-4 text-xs text-muted">Ao incluir, todo pedido ligado ao dado que ainda não saiu tem a nota refeita; quem ainda não pagou é barrado. Endereço: CEP, número e complemento separados por vírgula.</p>
      {lista.length > 5 && (
        <div className="mb-3 flex h-10 max-w-sm items-center gap-2 rounded-full bg-white px-4 ring-1 ring-black/10">
          <Icon name="search" className="size-4 text-faint" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar na lista" aria-label="Procurar na lista de bloqueio" className="h-full flex-1 bg-transparent text-sm outline-none" />
        </div>
      )}
      {visiveis.length === 0 ? (
        <Vazio icone="shield" titulo={lista.length ? "Nada encontrado" : "Lista vazia"} texto={lista.length ? undefined : "Inclua aqui CPF, e-mail, telefone, endereço, aparelho ou cartão de fraudes conhecidas."} />
      ) : (
        <div className="-mx-4 overflow-x-auto">
          <table className="tabela min-w-[760px]">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Dado</th>
                <th>Motivo</th>
                <th>Quem incluiu</th>
                <th>Quando</th>
                <th>
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((l) => (
                <tr key={l.id} className="group">
                  <td>
                    <Chip>{ROTULO_DADO[l.tipo]}</Chip>
                  </td>
                  <td className="font-medium break-all">{l.rotulo}</td>
                  <td className="text-muted">
                    {l.motivo}
                    {l.pedidoNumero && <span className="block text-xs">do pedido #{l.pedidoNumero}</span>}
                  </td>
                  <td>{l.quem ?? "sistema"}</td>
                  <td className="text-muted tabular">{data(l.criadoEm)}</td>
                  <td className="text-right">
                    {podeRemover && (
                      <button
                        onClick={() => setRemover(l)}
                        className="inline-flex h-8 items-center rounded-full px-2.5 text-sm font-semibold text-ink opacity-0 group-hover:opacity-100 hover:bg-fundo-painel focus-visible:opacity-100"
                      >
                        Tirar da lista
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {remover && (
        <div role="dialog" aria-modal="true" aria-label="Tirar da lista de bloqueio" className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onKeyDown={(e) => e.key === "Escape" && setRemover(null)}>
          <div className="w-full max-w-md rounded-[22px] bg-white p-5 shadow-xl">
            <h2 className="text-lg font-bold">Tirar da lista de bloqueio?</h2>
            <p className="mt-2 text-sm text-muted">
              {ROTULO_DADO[remover.tipo]} <strong className="text-ink">{remover.rotulo}</strong> foi incluído por {remover.quem ?? "sistema"}: {remover.motivo}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Botao tom="ghost" onClick={() => setRemover(null)} autoFocus>
                Manter
              </Botao>
              <Botao tom="perigo" onClick={() => tirar(remover)} disabled={ocupado}>
                Tirar da lista
              </Botao>
            </div>
          </div>
        </div>
      )}
      {aviso}
    </Card>
  );
}
