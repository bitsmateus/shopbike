"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ESTOQUE_LIMITE_MAX, INFO_ALERTA, TIPOS_ALERTA, type TipoAlerta } from "@/modules/alertas";
import { ligarAlertaEmail, mudarLimiteEstoque } from "@/modules/alertas/acoes";
import type { LinhaAlerta } from "@/modules/alertas/repositorio";
import { PERMISSOES } from "@/modules/auth/permissoes";
import { Icon } from "@/ui/icons";
import { Interruptor, useAviso } from "@/ui/painel/controles";
import { Card, Chip, Vazio, type Tom } from "@/ui/painel/ui";

const dataHora = (d: string) =>
  new Date(d).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const rotuloPermissao = (p: string) => PERMISSOES.find((x) => x.chave === p)?.rotulo ?? p;
const EMAIL: Record<string, { texto: string; tom: Tom }> = {
  enviado: { texto: "E-mail enviado", tom: "ok" },
  bloqueado: { texto: "E-mail retido (homologação)", tom: "neutro" },
  sem_destino: { texto: "Ninguém para receber", tom: "neutro" },
  erro: { texto: "E-mail falhou", tom: "red" },
  enviando: { texto: "Enviando", tom: "info" },
};

export function AlertasInternos({ email, estoqueLimite, historico, smtp }: { email: Record<TipoAlerta, boolean>; estoqueLimite: number; historico: LinhaAlerta[]; smtp: boolean }) {
  const [ligados, setLigados] = useState(email);
  const [limite, setLimite] = useState(String(estoqueLimite));
  const [limiteSalvo, setLimiteSalvo] = useState(estoqueLimite);
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();

  function alternar(t: TipoAlerta, v: boolean) {
    setErro("");
    setLigados((l) => ({ ...l, [t]: v }));
    iniciar(async () => {
      const r = await ligarAlertaEmail(t, v);
      if (!r.ok) {
        setLigados((l) => ({ ...l, [t]: !v }));
        setErro(r.erro);
        return;
      }
      avisar(`E-mail do alerta "${INFO_ALERTA[t].rotulo}" ${v ? "ligado" : "desligado"}`);
    });
  }

  function salvarLimite(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    iniciar(async () => {
      const r = await mudarLimiteEstoque(limite);
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      setLimiteSalvo(Number(limite));
      avisar("Limite do estoque baixo salvo");
    });
  }

  return (
    <div className="grid gap-4">
      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="tabela">
            <thead>
              <tr>
                <th>Alerta e quando sai</th>
                <th className="hidden md:table-cell">Quem recebe</th>
                <th className="hidden sm:table-cell">Sino</th>
                <th>E-mail</th>
              </tr>
            </thead>
            <tbody>
              {TIPOS_ALERTA.map((t) => (
                <tr key={t}>
                  <td>
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <Icon name={INFO_ALERTA[t].icone} className="size-4 text-muted" /> {INFO_ALERTA[t].rotulo}
                    </span>
                    <p className="mt-0.5 max-w-[440px] text-xs text-muted">{INFO_ALERTA[t].quando}</p>
                    {t === "estoque_baixo" && (
                      <form onSubmit={salvarLimite} className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                        <label htmlFor="estoque-limite" className="text-muted">
                          Avisar com até
                        </label>
                        <input
                          id="estoque-limite"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={ESTOQUE_LIMITE_MAX}
                          value={limite}
                          onChange={(e) => setLimite(e.target.value)}
                          className="campo h-8 w-16 rounded-xl text-center text-sm font-semibold tabular"
                        />
                        <span className="text-muted">unidades à venda</span>
                        {Number(limite) !== limiteSalvo && (
                          <button disabled={pendente} className="rounded-full bg-ink px-3 py-1 font-semibold text-white disabled:opacity-60">
                            Salvar
                          </button>
                        )}
                      </form>
                    )}
                  </td>
                  <td className="hidden text-sm md:table-cell">
                    Perfis com &quot;{rotuloPermissao(INFO_ALERTA[t].permissao)}
                    &quot;
                  </td>
                  <td className="hidden sm:table-cell">
                    <Chip tom="ok">Sempre</Chip>
                  </td>
                  <td>
                    <Interruptor ligado={ligados[t]} onChange={(v) => !pendente && alternar(t, v)} rotulo={`E-mail: ${INFO_ALERTA[t].rotulo}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {erro && (
          <p role="alert" className="mx-5 my-3 rounded-[var(--radius-tile)] bg-danger-50 px-3 py-2.5 text-sm font-semibold text-danger">
            {erro}
          </p>
        )}
        <p className="border-t border-black/5 px-5 py-3 text-xs text-muted">
          O sino mostra cada alerta para quem tem a permissão. O e-mail vai para os mesmos usuários; cada um pode desligar para si em{" "}
          <Link href="/admin/conta" className="font-semibold underline underline-offset-2">
            Minha conta
          </Link>
          .{!smtp && " O e-mail do servidor não está configurado: por enquanto, só o sino."} Na homologação, só recebem os endereços liberados (EMAIL_PERMITIDOS).
        </p>
      </Card>

      <Card titulo="Últimos alertas">
        {historico.length === 0 ? (
          <Vazio icone="bell" titulo="Nenhum alerta ainda" texto="Novos pedidos, pedidos em análise, integração parada e estoque baixo aparecem aqui e no sino." />
        ) : (
          <div className="overflow-x-auto">
            <table className="tabela min-w-[720px]">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Alerta</th>
                  <th>E-mail</th>
                </tr>
              </thead>
              <tbody>
                {historico.map((a) => (
                  <tr key={a.id}>
                    <td className="tabular">{dataHora(a.criadoEm)}</td>
                    <td>
                      {a.link ? (
                        <Link href={a.link} className="font-semibold underline-offset-2 hover:underline">
                          {a.titulo}
                        </Link>
                      ) : (
                        <span className="font-semibold">{a.titulo}</span>
                      )}
                      <p className="mt-0.5 text-xs text-muted">{a.texto}</p>
                    </td>
                    <td>
                      {a.emailStatus ? <Chip tom={EMAIL[a.emailStatus]?.tom ?? "neutro"}>{EMAIL[a.emailStatus]?.texto ?? a.emailStatus}</Chip> : <span className="text-xs text-muted">Só no sino</span>}
                      {a.emailStatus === "erro" && a.emailErro && <p className="mt-1 max-w-[280px] text-xs text-muted">{a.emailErro}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {aviso}
    </div>
  );
}
