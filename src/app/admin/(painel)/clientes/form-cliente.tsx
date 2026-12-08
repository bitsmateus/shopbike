"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import * as acoes from "@/modules/clientes/acoes-painel";
import { Gaveta } from "@/ui/painel/controles";
import { Botao, CampoPainel, SelectPainel } from "@/ui/painel/ui";
import { mascaraDoc, mascaraFone } from "@/ui/loja/mascaras";

export type Grupo = { id: string; nome: string; descricao: string };
export type ClienteForm = { id: string; nome: string; documento: string; email: string; whatsapp: string; nascimento: string; grupoId: string | null; conta: boolean };

/** Cadastro (sem `cliente`) ou edição pela equipe. O consentimento de marketing só o cliente dá, então não aparece aqui. */
export function FormCliente({ cliente, grupos, fechar }: { cliente?: ClienteForm; grupos: Grupo[]; fechar: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    nome: cliente?.nome ?? "",
    documento: cliente ? mascaraDoc(cliente.documento) : "",
    email: cliente?.email ?? "",
    whatsapp: cliente ? mascaraFone(cliente.whatsapp) : "",
    nascimento: cliente?.nascimento ?? "",
    grupoId: cliente?.grupoId ?? "",
  });
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const salvar = async () => {
    setOcupado(true);
    setErro("");
    const dados = { nome: f.nome, email: f.email, whatsapp: f.whatsapp, nascimento: f.nascimento, grupoId: f.grupoId || null };
    const r = cliente ? await acoes.editarCliente(cliente.id, dados) : await acoes.criarCliente({ ...dados, documento: f.documento });
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    fechar();
    if (!cliente && "id" in r) router.push(`/admin/clientes/${r.id}`);
    else router.refresh();
  };

  return (
    <Gaveta
      titulo={cliente ? "Editar cliente" : "Novo cliente"}
      sub={cliente ? undefined : "Para quem compra na loja física, lojistas e equipes. Quem compra no site entra sozinho."}
      fechar={fechar}
      rodape={
        <>
          <Botao tom="ghost" onClick={fechar}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-cliente" disabled={ocupado}>
            {ocupado ? "Salvando…" : "Salvar"}
          </Botao>
        </>
      }
    >
      <form
        id="form-cliente"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
      >
        <CampoPainel label="Nome completo ou razão social" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required maxLength={120} autoFocus />
        <CampoPainel label="CPF ou CNPJ" value={f.documento} onChange={(e) => setF({ ...f, documento: mascaraDoc(e.target.value) })} required readOnly={!!cliente} inputMode="numeric" dica={cliente ? "O documento não muda depois do cadastro." : undefined} />
        <CampoPainel
          label="E-mail"
          type="email"
          value={f.email}
          onChange={(e) => setF({ ...f, email: e.target.value })}
          required
          readOnly={cliente?.conta}
          dica={cliente?.conta ? "Tem conta na loja: o e-mail só muda pela área do cliente, com o código no e-mail novo." : undefined}
        />
        <CampoPainel label="WhatsApp" value={f.whatsapp} onChange={(e) => setF({ ...f, whatsapp: mascaraFone(e.target.value) })} required inputMode="tel" />
        <CampoPainel label="Nascimento (opcional)" type="date" value={f.nascimento} onChange={(e) => setF({ ...f, nascimento: e.target.value })} />
        <SelectPainel label="Grupo" value={f.grupoId} onChange={(e) => setF({ ...f, grupoId: e.target.value })} opcoes={[{ valor: "", rotulo: "Varejo (sem grupo)" }, ...grupos.map((g) => ({ valor: g.id, rotulo: g.nome }))]} />
        {erro && (
          <p role="alert" className="rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger">
            {erro}
          </p>
        )}
      </form>
    </Gaveta>
  );
}

/** Grupos de cliente: criar, renomear e apagar (quem estava no grupo volta para o Varejo). */
export function GruposClientes({ grupos, contagem, fechar }: { grupos: Grupo[]; contagem: Record<string, number>; fechar: () => void }) {
  const router = useRouter();
  const [editando, setEditando] = useState<Grupo | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const salvar = async () => {
    if (!editando) return;
    setOcupado(true);
    setErro("");
    const r = await acoes.salvarGrupo({ id: editando.id || undefined, nome: editando.nome, descricao: editando.descricao });
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    setEditando(null);
    router.refresh();
  };
  const apagar = async (g: Grupo) => {
    const n = contagem[g.id] ?? 0;
    if (!confirm(n ? `Apagar o grupo ${g.nome}? ${n} ${n === 1 ? "cliente volta" : "clientes voltam"} para o Varejo.` : `Apagar o grupo ${g.nome}?`)) return;
    const r = await acoes.apagarGrupo(g.id);
    if (!r.ok) return setErro(r.erro);
    router.refresh();
  };

  return (
    <Gaveta titulo="Grupos de clientes" sub="Quem está sem grupo é Varejo. O preço por grupo (lojista) entra quando a regra for confirmada." fechar={fechar}>
      <ul className="space-y-2">
        {grupos.map((g) => (
          <li key={g.id} className="tile flex items-center gap-3 p-3">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{g.nome}</span>
              <span className="block text-xs text-muted">
                {contagem[g.id] ?? 0} {(contagem[g.id] ?? 0) === 1 ? "cliente" : "clientes"}
                {g.descricao && ` · ${g.descricao}`}
              </span>
            </span>
            <Botao tom="ghost" tamanho="card" onClick={() => setEditando(g)}>
              Editar
            </Botao>
            <Botao tom="ghost" tamanho="card" className="text-danger" onClick={() => void apagar(g)} aria-label={`Apagar o grupo ${g.nome}`}>
              Apagar
            </Botao>
          </li>
        ))}
        {grupos.length === 0 && <li className="text-sm text-muted">Nenhum grupo ainda. Todos os clientes estão no Varejo.</li>}
      </ul>
      {editando ? (
        <form
          className="mt-5 grid gap-3 rounded-[var(--radius-tile)] bg-snow p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <CampoPainel label="Nome do grupo" value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} required maxLength={40} autoFocus />
          <CampoPainel label="Descrição (opcional)" value={editando.descricao} onChange={(e) => setEditando({ ...editando, descricao: e.target.value })} maxLength={200} />
          <div className="flex justify-end gap-2">
            <Botao tom="ghost" tamanho="card" type="button" onClick={() => setEditando(null)}>
              Cancelar
            </Botao>
            <Botao tamanho="card" disabled={ocupado}>
              {ocupado ? "Salvando…" : "Salvar grupo"}
            </Botao>
          </div>
        </form>
      ) : (
        <Botao className="mt-5" onClick={() => setEditando({ id: "", nome: "", descricao: "" })}>
          Novo grupo
        </Botao>
      )}
      {erro && (
        <p role="alert" className="mt-3 rounded-xl bg-danger-50 px-3 py-2 text-sm font-medium text-danger">
          {erro}
        </p>
      )}
    </Gaveta>
  );
}
