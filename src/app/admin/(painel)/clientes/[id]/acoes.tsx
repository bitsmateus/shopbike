"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import * as acoes from "@/modules/clientes/acoes-painel";
import { PRAZO_LGPD_DIAS } from "@/modules/clientes/regras";
import { Icon } from "@/ui/icons";
import { useAviso } from "@/ui/painel/controles";
import { Botao } from "@/ui/painel/ui";
import { FormCliente, type ClienteForm, type Grupo } from "../form-cliente";

export function EditarCliente({ cliente, grupos }: { cliente: ClienteForm; grupos: Grupo[] }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Botao tom="ink" tamanho="card" onClick={() => setAberto(true)}>
        Editar
      </Botao>
      {aberto && <FormCliente cliente={cliente} grupos={grupos} fechar={() => setAberto(false)} />}
    </>
  );
}

function Modal({ titulo, children, fechar }: { titulo: string; children: React.ReactNode; fechar: () => void }) {
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="alertdialog" aria-modal aria-labelledby="titulo-modal">
      <button className="absolute inset-0 bg-ink/30 backdrop-blur-[2px]" aria-label="Voltar" onClick={fechar} />
      <div className="rise relative w-full max-w-md rounded-[var(--radius-card)] bg-paper p-5 shadow-[var(--shadow-pop)]">
        <h2 id="titulo-modal" className="text-lg font-bold">
          {titulo}
        </h2>
        {children}
      </div>
    </div>
  );
}

/**
 * LGPD: "Excluir dados" fica à esquerda, separado e com contorno vermelho; é irreversível,
 * então pede confirmação digitando o nome do cliente. "Exportar dados" à direita.
 * Com pedido de exclusão aberto, mostra o prazo e a opção de recusar com motivo.
 */
export function AcoesLgpd({ id, nome, exclusao }: { id: string; nome: string; exclusao: { id: string; criadoEm: string } | null }) {
  const router = useRouter();
  const [modal, setModal] = useState<"excluir" | "recusar" | null>(null);
  const [digitado, setDigitado] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const { avisar, aviso } = useAviso();
  const confere = digitado.trim().toLowerCase() === nome.trim().toLowerCase();
  const [agora] = useState(() => Date.now());
  const resta = exclusao ? PRAZO_LGPD_DIAS - Math.floor((agora - new Date(exclusao.criadoEm).getTime()) / 86_400_000) : 0;
  const fechar = () => {
    setModal(null);
    setDigitado("");
    setMotivo("");
    setErro("");
  };

  const exportar = async () => {
    setOcupado(true);
    const r = await acoes.exportarCliente(id);
    setOcupado(false);
    if (!r.ok) return avisar(r.erro);
    const url = URL.createObjectURL(new Blob([JSON.stringify(r.dados, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "dados-do-cliente.json";
    a.click();
    URL.revokeObjectURL(url);
    avisar("Arquivo gerado · registrado na auditoria");
    router.refresh();
  };
  const excluir = async () => {
    setOcupado(true);
    const r = await acoes.anonimizarCliente(id, digitado);
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    fechar();
    router.refresh();
  };
  const recusar = async () => {
    if (!exclusao) return;
    setOcupado(true);
    const r = await acoes.recusarExclusao(exclusao.id, motivo, id);
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    fechar();
    avisar("Pedido recusado · o cliente recebe o motivo por e-mail");
    router.refresh();
  };

  return (
    <>
      {exclusao && (
        <p className="mt-4 rounded-[var(--radius-tile)] bg-warn-50 p-3 text-sm text-warn">
          <strong>O cliente pediu a exclusão dos dados.</strong> {resta >= 0 ? `Responder em até ${resta} ${resta === 1 ? "dia" : "dias"}.` : `Prazo vencido há ${-resta} ${resta === -1 ? "dia" : "dias"}.`}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Botao tom="ghost" className="mr-auto text-danger ring-danger/40 hover:bg-danger-50" onClick={() => setModal("excluir")}>
          {exclusao ? "Concluir exclusão" : "Excluir dados"}
        </Botao>
        {exclusao && (
          <Botao tom="ghost" onClick={() => setModal("recusar")}>
            Recusar
          </Botao>
        )}
        <Botao tom="ghost" onClick={() => void exportar()} disabled={ocupado}>
          <Icon name="download" className="size-4" /> Exportar dados
        </Botao>
      </div>

      {modal === "excluir" && (
        <Modal titulo={`Excluir os dados de ${nome}?`} fechar={fechar}>
          <p className="mt-1 text-sm text-muted">Nome, documento, contatos, nascimento, senha, endereços, favoritos e observações são apagados de vez, e o cliente sai das ofertas. Os pedidos ficam pelo prazo da lei (fiscal e antifraude). Não dá para desfazer.</p>
          <label className="mt-4 block">
            <span className="mb-1.5 block text-sm font-medium">
              Para confirmar, digite <strong className="text-ink">{nome}</strong>
            </span>
            <input autoFocus value={digitado} onChange={(e) => setDigitado(e.target.value)} className="campo h-11 w-full rounded-xl px-3 text-sm" autoComplete="off" />
          </label>
          {erro && (
            <p role="alert" className="mt-3 text-sm font-medium text-danger">
              {erro}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Botao tom="ghost" onClick={fechar}>
              Voltar
            </Botao>
            <Botao tom="perigo" disabled={!confere || ocupado} onClick={() => void excluir()}>
              {ocupado ? "Excluindo…" : "Excluir de vez"}
            </Botao>
          </div>
        </Modal>
      )}

      {modal === "recusar" && (
        <Modal titulo="Recusar o pedido de exclusão" fechar={fechar}>
          <p className="mt-1 text-sm text-muted">Use só quando houver motivo legal (ex.: troca ou garantia em andamento, cobrança pendente). O cliente recebe o motivo por e-mail.</p>
          <label className="mt-4 block">
            <span className="mb-1.5 block text-sm font-medium">Motivo</span>
            <textarea autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} className="campo h-24 w-full resize-none rounded-xl p-3 text-sm" />
          </label>
          {erro && (
            <p role="alert" className="mt-3 text-sm font-medium text-danger">
              {erro}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <Botao tom="ghost" onClick={fechar}>
              Voltar
            </Botao>
            <Botao disabled={motivo.trim().length < 5 || ocupado} onClick={() => void recusar()}>
              Recusar e avisar
            </Botao>
          </div>
        </Modal>
      )}
      {aviso}
    </>
  );
}

/** Observações da equipe com autor e data (gravadas no banco e na auditoria). */
export function ObservacoesEquipe({ id, inicial, autor, data }: { id: string; inicial: string; autor: string; data: string }) {
  const router = useRouter();
  const [rascunho, setRascunho] = useState(inicial);
  const [editando, setEditando] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const salvar = async () => {
    setOcupado(true);
    setErro("");
    const r = await acoes.salvarObservacoes(id, rascunho);
    setOcupado(false);
    if (!r.ok) return setErro(r.erro);
    setEditando(false);
    router.refresh();
  };

  return (
    <div className="rounded-[var(--radius-tile)] bg-snow p-3 text-sm">
      {editando ? (
        <>
          <textarea autoFocus value={rascunho} onChange={(e) => setRascunho(e.target.value)} maxLength={2000} className="campo h-28 w-full resize-none rounded-xl p-3 text-sm" aria-label="Observações da equipe" />
          {erro && (
            <p role="alert" className="mt-1 text-xs font-medium text-danger">
              {erro}
            </p>
          )}
          <div className="mt-2 flex justify-end gap-2">
            <Botao
              tom="ghost"
              tamanho="card"
              onClick={() => {
                setRascunho(inicial);
                setEditando(false);
              }}
            >
              Cancelar
            </Botao>
            <Botao tamanho="card" disabled={ocupado} onClick={() => void salvar()}>
              {ocupado ? "Salvando…" : "Salvar"}
            </Botao>
          </div>
        </>
      ) : (
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            {inicial ? (
              <>
                <p className="whitespace-pre-line text-ink-2">{inicial}</p>
                <p className="mt-1.5 text-xs text-muted">
                  {autor} · {data}
                </p>
              </>
            ) : (
              <p className="text-muted">Nenhuma observação.</p>
            )}
          </div>
          <button onClick={() => setEditando(true)} className="inline-flex h-8 items-center rounded-full px-2.5 text-[13px] font-semibold hover:bg-white">
            Editar
          </button>
        </div>
      )}
    </div>
  );
}
