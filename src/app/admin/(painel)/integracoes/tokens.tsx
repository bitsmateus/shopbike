"use client";

/* Tokens de API (Passo 26): criar (o token aparece uma vez), ver uso das últimas 24 h e revogar. */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ESCOPOS, LIMITE_PADRAO_MINUTO, ROTULO_ESCOPO, type Escopo } from "@/modules/api";
import * as acoes from "@/modules/api/acoes-painel";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, Vazio } from "@/ui/painel/ui";

export type TokenTela = {
  id: string;
  nome: string;
  prefixo: string;
  escopos: string[];
  limitePorMinuto: number;
  criadoEm: string;
  ultimoUsoEm: string | null;
  chamadas24h: number;
  erros24h: number;
};

const dataHora = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const rotuloCurto = (e: string) => (ROTULO_ESCOPO[e as Escopo] ?? e).split(" (")[0];

export function TokensApi({ tokens }: { tokens: TokenTela[] }) {
  const router = useRouter();
  const [criando, setCriando] = useState(false);
  const [nome, setNome] = useState("");
  const [escopos, setEscopos] = useState<Escopo[]>(["catalogo"]);
  const [limite, setLimite] = useState(String(LIMITE_PADRAO_MINUTO));
  const [erro, setErro] = useState("");
  const [novo, setNovo] = useState<{ nome: string; token: string } | null>(null);
  const [ocupado, iniciar] = useTransition();
  const { avisar, aviso } = useAviso();

  const criar = () =>
    iniciar(async () => {
      setErro("");
      const r = await acoes.criarTokenApi({ nome, escopos, limitePorMinuto: limite });
      if (!r.ok) return setErro(r.erro);
      setNovo({ nome, token: r.token });
      setCriando(false);
      setNome("");
      setEscopos(["catalogo"]);
      setLimite(String(LIMITE_PADRAO_MINUTO));
      router.refresh();
    });

  const revogar = (t: TokenTela) => {
    if (!confirm(`Revogar o token "${t.nome}"? A integração que usa este token para de funcionar na hora. Não dá para desfazer.`)) return;
    iniciar(async () => {
      const r = await acoes.revogarTokenApi(t.id);
      if (!r.ok) return avisar(r.erro);
      avisar("Token revogado");
      router.refresh();
    });
  };

  const copiar = async (t: string) => {
    try {
      await navigator.clipboard.writeText(t);
      avisar("Token copiado");
    } catch {
      avisar("Selecione o token e copie");
    }
  };

  return (
    <Card
      titulo="Tokens de API"
      className="overflow-hidden"
      ferramentas={
        !criando ? (
          <Botao tom="ink" tamanho="card" onClick={() => (setCriando(true), setNovo(null))}>
            <Icon name="plus" className="size-4" /> Novo token
          </Botao>
        ) : undefined
      }
    >
      {novo && (
        <div className="mb-4 rounded-[var(--radius-tile)] bg-ok-50 p-4 ring-1 ring-ok/20" role="status">
          <p className="text-sm font-semibold">Token de “{novo.nome}” criado. Copie agora: ele não aparece de novo.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 rounded-lg bg-white px-3 py-2 font-mono text-xs break-all ring-1 ring-line" aria-label="Token novo">
              {novo.token}
            </code>
            <Botao tom="ghost" tamanho="card" onClick={() => copiar(novo.token)}>
              <Icon name="copy" className="size-4" /> Copiar
            </Botao>
          </div>
          <p className="mt-2 text-xs text-muted">No n8n: cabeçalho Authorization com o valor “Bearer ” seguido do token.</p>
        </div>
      )}

      {criando && (
        <div className="mb-4 grid gap-3 rounded-[var(--radius-tile)] bg-white p-4 ring-1 ring-line">
          <CampoPainel label="Integração" placeholder="Ex.: IA Bia (n8n)" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} />
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold">Pode acessar</legend>
            <div className="grid gap-1.5">
              {ESCOPOS.map((e) => (
                <label key={e} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-[var(--color-ink)]" checked={escopos.includes(e)} onChange={(ev) => setEscopos(ev.target.checked ? [...escopos, e] : escopos.filter((x) => x !== e))} />
                  {ROTULO_ESCOPO[e]}
                </label>
              ))}
            </div>
          </fieldset>
          <CampoPainel label="Limite por minuto" type="number" min={1} max={600} value={limite} onChange={(e) => setLimite(e.target.value)} dica="Chamadas acima disso recebem erro 429 até o minuto virar." />
          {erro && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {erro}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Botao tom="ghost" tamanho="card" onClick={() => (setCriando(false), setErro(""))}>
              Cancelar
            </Botao>
            <Botao tom="ink" tamanho="card" disabled={ocupado} onClick={criar}>
              Criar token
            </Botao>
          </div>
        </div>
      )}

      {tokens.length === 0 ? (
        <Vazio icone="lock" titulo="Nenhum token criado" texto="Crie um token para cada integração que chama a loja (IA, CRM)." />
      ) : (
        <div className="-mx-5 overflow-x-auto">
          <table className="tabela min-w-[720px]">
            <thead>
              <tr>
                <th>Integração</th>
                <th>Pode acessar</th>
                <th>Limite</th>
                <th>Uso (24 h)</th>
                <th>Último uso</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tokens.map((t) => (
                <tr key={t.id}>
                  <td>
                    <span className="block font-semibold">{t.nome}</span>
                    <span className="font-mono text-xs text-muted">{t.prefixo}…</span>
                  </td>
                  <td className="max-w-[260px] text-sm">{t.escopos.map(rotuloCurto).join(", ")}</td>
                  <td>
                    <Chip>{t.limitePorMinuto}/min</Chip>
                  </td>
                  <td className="text-sm tabular">
                    {t.chamadas24h}
                    {t.erros24h > 0 && <span className="ml-1 text-danger">({t.erros24h} com erro)</span>}
                  </td>
                  <td className="text-sm">{t.ultimoUsoEm ? dataHora(t.ultimoUsoEm) : "Nunca"}</td>
                  <td className="text-right">
                    <button className="text-sm font-semibold text-danger" disabled={ocupado} onClick={() => revogar(t)}>
                      Revogar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">O token aparece uma única vez, na criação. Cada chamada fica no log com data, rota e resultado (30 dias).</p>
      {aviso}
    </Card>
  );
}
