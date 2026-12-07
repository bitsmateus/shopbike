"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn } from "@/lib/format";
import * as acoes from "@/modules/usuarios/acoes";
import { Icon } from "@/ui/icons";
import { Abas, Gaveta, useAviso } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, SelectPainel } from "@/ui/painel/ui";

type Usuario = {
  id: string;
  nome: string;
  email: string;
  perfil: string;
  ativo: boolean;
  totpAtivo: boolean;
  ultimoAcesso: string | null;
  criadoEm: string;
  conviteAberto: boolean;
  bloqueado: boolean;
};
type Perfil = { nome: string; permissoes: string[]; descontoMax: number | null; sistema: boolean; usuarios: number };
type Resultado = { ok: true; msg: string } | { ok: false; erro: string };

const abas = ["Usuários", "Perfis e permissões"] as const;
const ADMIN = "Administrador";

function quando(iso: string | null) {
  if (!iso) return "nunca entrou";
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  if (min < 2) return "agora";
  if (min < 60) return `há ${min} min`;
  if (min < 24 * 60) return `há ${Math.round(min / 60)} h`;
  return d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

const iniciais = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

export function TelaUsuarios({ eu, usuarios, perfis, permissoes }: { eu: string; usuarios: Usuario[]; perfis: Perfil[]; permissoes: { chave: string; rotulo: string }[] }) {
  const [aba, setAba] = useState<(typeof abas)[number]>("Usuários");
  const [convidando, setConvidando] = useState(false);
  const [editando, setEditando] = useState<Usuario | null>(null);
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  const { avisar, aviso } = useAviso();

  /** Roda uma ação do servidor, mostra o resultado e atualiza a lista. Devolve se deu certo. */
  const executar = (fn: () => Promise<Resultado>, depois?: () => void) =>
    iniciar(async () => {
      const r = await fn();
      avisar(r.ok ? r.msg : r.erro);
      if (r.ok) {
        depois?.();
        router.refresh();
      }
    });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Abas abas={abas} ativa={aba} onChange={setAba} />
        <span className="flex-1" />
        {aba === "Usuários" && (
          <Botao tom="ink" onClick={() => setConvidando(true)}>
            <Icon name="plus" className="size-4" /> Convidar pessoa
          </Botao>
        )}
      </div>

      {aba === "Usuários" && (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="tabela min-w-[860px]">
              <thead>
                <tr>
                  <th>Usuário</th>
                  <th>Perfil</th>
                  <th>Autenticador</th>
                  <th>Último acesso</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {usuarios.map((u) => (
                  <tr key={u.id} className={cn(!u.ativo && "opacity-60")} data-usuario={u.email}>
                    <td>
                      <span className="flex items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white">{iniciais(u.nome)}</span>
                        <span>
                          <span className="block font-semibold">
                            {u.nome} {u.id === eu && <span className="text-xs font-normal text-muted">(você)</span>}
                          </span>
                          <span className="text-xs text-muted">{u.email}</span>
                        </span>
                      </span>
                    </td>
                    <td>
                      <Chip tom={u.perfil === ADMIN ? "ink" : "neutro"}>{u.perfil}</Chip>
                    </td>
                    <td>{u.totpAtivo ? <Chip tom="ok">Ativo</Chip> : <Chip tom="warn">Configura no 1º login</Chip>}</td>
                    <td className="text-sm">{quando(u.ultimoAcesso)}</td>
                    <td>
                      {!u.ativo ? (
                        <Chip tom="apagado">Desativado</Chip>
                      ) : u.bloqueado ? (
                        <Chip tom="red">Bloqueado 15 min</Chip>
                      ) : u.conviteAberto && !u.ultimoAcesso ? (
                        <Chip tom="info">Convite enviado</Chip>
                      ) : (
                        <Chip tom="ok">Ativo</Chip>
                      )}
                    </td>
                    <td className="text-right">
                      <button onClick={() => setEditando(u)} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-sm font-semibold ring-1 ring-black/10 hover:ring-ink">
                        Gerenciar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-black/5 px-5 py-3 text-xs text-muted">
            Quem é convidado recebe um e-mail para criar a senha e configura o Google Authenticator no primeiro login. Desativar desconecta a pessoa na hora.
          </p>
        </Card>
      )}

      {aba === "Perfis e permissões" && <MatrizPerfis perfis={perfis} permissoes={permissoes} pendente={pendente} salvar={(nome, ps, desc) => executar(() => acoes.salvarPerfil(nome, ps, desc))} />}

      {convidando && <Convidar perfis={perfis} pendente={pendente} fechar={() => setConvidando(false)} enviar={(d) => executar(() => acoes.convidarUsuario(d), () => setConvidando(false))} />}

      {editando && (
        <Gerenciar
          u={editando}
          souEu={editando.id === eu}
          perfis={perfis}
          pendente={pendente}
          fechar={() => setEditando(null)}
          executar={(fn) => executar(fn, () => setEditando(null))}
        />
      )}
      {aviso}
    </>
  );
}

function Convidar({ perfis, pendente, fechar, enviar }: { perfis: Perfil[]; pendente: boolean; fechar: () => void; enviar: (d: { nome: string; email: string; perfil: string }) => void }) {
  const [d, setD] = useState({ nome: "", email: "", perfil: perfis.find((p) => p.nome !== ADMIN)?.nome ?? ADMIN });
  return (
    <Gaveta
      titulo="Convidar pessoa"
      sub="A pessoa recebe um e-mail para criar a senha (vale 7 dias) e, no primeiro login, configura o Google Authenticator."
      fechar={fechar}
      largura="max-w-lg"
      rodape={
        <>
          <Botao tom="ghost" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao tom="ink" disabled={pendente || !d.nome || !d.email} onClick={() => enviar(d)}>
            {pendente ? "Enviando…" : "Enviar convite"}
          </Botao>
        </>
      }
    >
      <div className="grid gap-3">
        <CampoPainel label="Nome" value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} autoFocus />
        <CampoPainel label="E-mail" type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} />
        <SelectPainel label="Perfil" opcoes={perfis.map((p) => p.nome)} value={d.perfil} onChange={(e) => setD({ ...d, perfil: e.target.value })} />
        <p className="text-xs text-muted">O que cada perfil pode fazer está na aba “Perfis e permissões”.</p>
      </div>
    </Gaveta>
  );
}

function Gerenciar({ u, souEu, perfis, pendente, fechar, executar }: { u: Usuario; souEu: boolean; perfis: Perfil[]; pendente: boolean; fechar: () => void; executar: (fn: () => Promise<Resultado>) => void }) {
  const [d, setD] = useState({ nome: u.nome, perfil: u.perfil });
  const [confirmar, setConfirmar] = useState<null | "desativar" | "autenticador">(null);
  const mudou = d.nome !== u.nome || d.perfil !== u.perfil;
  return (
    <Gaveta titulo={u.nome} sub={u.email} fechar={fechar} largura="max-w-lg" rodape={<Botao tom="ink" disabled={pendente || !mudou} onClick={() => executar(() => acoes.alterarUsuario(u.id, d))}>Salvar alterações</Botao>}>
      <div className="grid gap-3">
        <CampoPainel label="Nome" value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} />
        <SelectPainel label="Perfil" opcoes={perfis.map((p) => p.nome)} value={d.perfil} onChange={(e) => setD({ ...d, perfil: e.target.value })} disabled={souEu} />
        {souEu && <p className="text-xs text-muted">Você não pode mudar o seu próprio perfil.</p>}
      </div>

      <p className="mt-6 mb-2 text-sm font-semibold">Ajuda com o acesso</p>
      <div className="space-y-2">
        {u.conviteAberto && !u.ultimoAcesso && u.ativo && (
          <Linha icone="send" titulo="Reenviar convite" texto="Manda um link novo de 7 dias (o anterior deixa de valer)." acao="Reenviar" onClick={() => executar(() => acoes.reenviarConvite(u.id))} pendente={pendente} />
        )}
        {u.ativo && (
          <Linha icone="mail" titulo="Enviar link de senha nova" texto="Para quem esqueceu a senha. O link vale 30 minutos." acao="Enviar" onClick={() => executar(() => acoes.enviarLinkSenha(u.id))} pendente={pendente} />
        )}
        {u.bloqueado && <Linha icone="lock" titulo="Desbloquear" texto="Errou a senha 5 vezes. Libera para tentar de novo agora." acao="Desbloquear" onClick={() => executar(() => acoes.desbloquear(u.id))} pendente={pendente} />}
        {u.totpAtivo && !souEu && (
          <Linha
            icone="device"
            titulo="Redefinir o Google Authenticator"
            texto="Perdeu ou trocou de celular. No próximo login aparece um QR Code novo; a pessoa sai de todos os aparelhos."
            acao={confirmar === "autenticador" ? "Confirmar" : "Redefinir"}
            perigo={confirmar === "autenticador"}
            onClick={() => (confirmar === "autenticador" ? executar(() => acoes.redefinirAutenticador(u.id)) : setConfirmar("autenticador"))}
            pendente={pendente}
          />
        )}
      </div>

      {!souEu && (
        <>
          <p className="mt-6 mb-2 text-sm font-semibold">Acesso</p>
          {u.ativo ? (
            <Linha
              icone="ban"
              titulo="Desativar acesso"
              texto="A pessoa é desconectada na hora e não entra mais. O histórico dela continua na auditoria."
              acao={confirmar === "desativar" ? "Confirmar" : "Desativar"}
              perigo
              onClick={() => (confirmar === "desativar" ? executar(() => acoes.definirAtivo(u.id, false)) : setConfirmar("desativar"))}
              pendente={pendente}
            />
          ) : (
            <Linha icone="check" titulo="Reativar acesso" texto="Volta a entrar com a mesma senha e o mesmo autenticador." acao="Reativar" onClick={() => executar(() => acoes.definirAtivo(u.id, true))} pendente={pendente} />
          )}
        </>
      )}
    </Gaveta>
  );
}

function Linha({ icone, titulo, texto, acao, onClick, perigo, pendente }: { icone: "send" | "mail" | "lock" | "device" | "ban" | "check"; titulo: string; texto: string; acao: string; onClick: () => void; perigo?: boolean; pendente: boolean }) {
  return (
    <div className="tile flex items-center gap-3 p-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white ring-1 ring-black/5">
        <Icon name={icone} className="size-4" />
      </span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="block font-semibold">{titulo}</span>
        <span className="text-muted">{texto}</span>
      </span>
      <button disabled={pendente} onClick={onClick} className={cn("h-8 shrink-0 rounded-full px-3 text-sm font-semibold ring-1 disabled:opacity-50", perigo ? "bg-danger text-white ring-danger" : "bg-white ring-black/10 hover:ring-ink")}>
        {acao}
      </button>
    </div>
  );
}

function MatrizPerfis({ perfis, permissoes, pendente, salvar }: { perfis: Perfil[]; permissoes: { chave: string; rotulo: string }[]; pendente: boolean; salvar: (nome: string, p: string[], d: number | null) => void }) {
  const [estado, setEstado] = useState(() => Object.fromEntries(perfis.map((p) => [p.nome, { permissoes: p.permissoes, descontoMax: p.descontoMax }])));
  const mudou = (nome: string) => {
    const p = perfis.find((x) => x.nome === nome)!;
    const e = estado[nome];
    return e.descontoMax !== p.descontoMax || e.permissoes.length !== p.permissoes.length || e.permissoes.some((x) => !p.permissoes.includes(x));
  };
  const alternar = (nome: string, chave: string) =>
    setEstado((s) => ({ ...s, [nome]: { ...s[nome], permissoes: s[nome].permissoes.includes(chave) ? s[nome].permissoes.filter((x) => x !== chave) : [...s[nome].permissoes, chave] } }));

  return (
    <Card className="overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="tabela min-w-[900px]">
          <thead>
            <tr>
              <th className="sticky left-0 bg-[#f7f6f5]">Permissão</th>
              {perfis.map((p) => (
                <th key={p.nome} className="text-center">
                  {p.nome}
                  <span className="block text-[10px] font-normal normal-case">
                    {p.usuarios} {p.usuarios === 1 ? "pessoa" : "pessoas"}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {permissoes.map((perm) => (
              <tr key={perm.chave}>
                <td className="sticky left-0 bg-[#f7f6f5] font-medium">{perm.rotulo}</td>
                {perfis.map((p) => {
                  const admin = p.nome === ADMIN;
                  const marcado = admin ? perm.chave !== "vendas.proprias" : estado[p.nome].permissoes.includes(perm.chave);
                  return (
                    <td key={p.nome} className="text-center">
                      <input type="checkbox" checked={marcado} disabled={admin} onChange={() => alternar(p.nome, perm.chave)} aria-label={`${p.nome}: ${perm.rotulo}`} className="size-4 accent-[var(--color-ink)]" />
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <td className="sticky left-0 bg-[#f7f6f5] font-medium">Desconto máximo no link</td>
              {perfis.map((p) => (
                <td key={p.nome} className="text-center text-sm font-semibold">
                  {p.nome === ADMIN ? (
                    "Livre"
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        placeholder="livre"
                        value={estado[p.nome].descontoMax ?? ""}
                        onChange={(e) => setEstado((s) => ({ ...s, [p.nome]: { ...s[p.nome], descontoMax: e.target.value === "" ? null : Math.max(0, Math.min(100, Math.round(Number(e.target.value)))) } }))}
                        aria-label={`Desconto máximo do perfil ${p.nome}`}
                        className="h-8 w-16 rounded-lg bg-white text-center ring-1 ring-black/10"
                      />
                      %
                    </span>
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <td className="sticky left-0 bg-[#f7f6f5]" />
              {perfis.map((p) => (
                <td key={p.nome} className="text-center">
                  {p.nome === ADMIN ? (
                    <span className="text-xs text-muted">Sempre tudo</span>
                  ) : (
                    <Botao tom="ink" disabled={pendente || !mudou(p.nome)} onClick={() => salvar(p.nome, estado[p.nome].permissoes, estado[p.nome].descontoMax)}>
                      Salvar
                    </Botao>
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="border-t border-black/5 px-5 py-3 text-xs text-muted">
        Quem não tem a permissão não vê a área no menu e, se abrir o endereço direto, recebe “sem permissão”. Toda mudança fica na Auditoria.
      </p>
    </Card>
  );
}
