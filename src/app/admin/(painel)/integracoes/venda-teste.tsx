"use client";

/*
 * Venda de teste da Bruning (combinada em 17/12/2026): um item de verdade, cliente de teste e a
 * observação "TESTE DE INTEGRAÇÃO - NÃO FINALIZAR". Conferir monta sem enviar; Enviar exige a
 * confirmação de que foi combinado com a Bruning. Depois a loja cancela a venda no JOB.
 */
import { useState, useTransition } from "react";
import { reais } from "@/lib/format";
import * as acoes from "@/modules/erp-bruning/acoes";
import { NUMERO_VENDA_TESTE, OBS_VENDA_TESTE, type VendaBruning, type VendaConsultada } from "@/modules/erp-bruning/venda";
import { Icon } from "@/ui/icons";
import { Gaveta } from "@/ui/painel/controles";
import { Botao, CampoPainel, Card, Chip, SelectPainel } from "@/ui/painel/ui";

type Form = {
  numero: string;
  codigoErp: string;
  qtd: string;
  nome: string;
  documento: string;
  fone: string;
  cep: string;
  logradouro: string;
  numeroEnd: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  formaPagamento: "pix" | "cartao";
};

const reaisTexto = (s: string) => reais(Math.round(Number(s) * 100));

export function VendaTeste({ configurado, cnpjLoja }: { configurado: boolean; cnpjLoja: string }) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <Card titulo="Venda de teste da Bruning" className="mt-4">
        <p className="text-sm text-ink-2">
          Só no dia combinado com a Bruning. Envia uma venda de verdade para o JOB, com um produto real, um cliente de teste e a observação &ldquo;{OBS_VENDA_TESTE}&rdquo;. Depois de conferir pelo
          botão Consultar, a loja cancela a venda no JOB.
        </p>
        <div className="mt-3">
          <Botao tom="ghost" onClick={() => setAberta(true)} disabled={!configurado}>
            <Icon name="sync" className="size-4" /> Preparar venda de teste
          </Botao>
        </div>
      </Card>
      {/* fora do Card: o vidro dele prenderia a gaveta (position: fixed) dentro do cartão */}
      {aberta && <GavetaVendaTeste cnpjLoja={cnpjLoja} fechar={() => setAberta(false)} />}
    </>
  );
}

function GavetaVendaTeste({ cnpjLoja, fechar }: { cnpjLoja: string; fechar: () => void }) {
  const [f, setF] = useState<Form>({
    numero: String(NUMERO_VENDA_TESTE),
    codigoErp: "",
    qtd: "1",
    nome: "CLIENTE TESTE INTEGRACAO",
    documento: cnpjLoja,
    fone: "",
    cep: "",
    logradouro: "",
    numeroEnd: "",
    complemento: "",
    bairro: "",
    cidade: "Tubarão",
    uf: "SC",
    formaPagamento: "pix",
  });
  const [pendente, comecar] = useTransition();
  const [erro, setErro] = useState("");
  const [previa, setPrevia] = useState<{ venda: VendaBruning; estoque: number } | null>(null);
  const [combinado, setCombinado] = useState(false);
  const [enviada, setEnviada] = useState("");
  const [situacao, setSituacao] = useState<{ venda: VendaConsultada | null } | null>(null);

  const mudar = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setF({ ...f, [k]: e.target.value });
    setPrevia(null);
    setCombinado(false);
  };
  const dados = () => ({
    numero: f.numero,
    codigoErp: f.codigoErp,
    qtd: f.qtd,
    cliente: { nome: f.nome, documento: f.documento, fone: f.fone },
    endereco: { cep: f.cep, logradouro: f.logradouro, numero: f.numeroEnd, complemento: f.complemento, bairro: f.bairro, cidade: f.cidade, uf: f.uf },
    formaPagamento: f.formaPagamento,
  });

  const conferir = () =>
    comecar(async () => {
      setErro("");
      setEnviada("");
      const r = await acoes.conferirVendaTeste(dados());
      if (!r.ok) return setErro(r.erro);
      setPrevia({ venda: r.venda, estoque: r.estoque });
    });
  const enviar = () =>
    comecar(async () => {
      setErro("");
      const r = await acoes.enviarVendaTeste(dados());
      if (!r.ok) return setErro(r.erro);
      setEnviada(r.mensagem);
      setCombinado(false);
    });
  const consultar = () =>
    comecar(async () => {
      setErro("");
      const r = await acoes.consultarVendaTeste(Number(f.numero));
      if (!r.ok) return setErro(r.erro);
      setSituacao({ venda: r.venda });
    });

  return (
    <Gaveta
      titulo="Venda de teste da Bruning"
      sub="Confira antes de enviar. Cada número só pode ser enviado uma vez."
      fechar={fechar}
      rodape={
        <div className="flex w-full flex-wrap items-center gap-2">
          <Botao tom="ghost" onClick={consultar} disabled={pendente}>
            Consultar situação
          </Botao>
          <span className="flex-1" />
          <Botao tom="ghost" onClick={conferir} disabled={pendente}>
            Conferir
          </Botao>
          <Botao onClick={enviar} disabled={pendente || !previa || !combinado || Boolean(enviada)}>
            {pendente ? "Aguarde…" : "Enviar para a Bruning"}
          </Botao>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoPainel label="Número da venda (id_venda_site)" inputMode="numeric" value={f.numero} onChange={mudar("numero")} dica="De 999000000 a 999999999, longe dos pedidos reais." />
        <SelectPainel
          label="Forma de pagamento"
          value={f.formaPagamento}
          onChange={mudar("formaPagamento")}
          opcoes={[
            { valor: "pix", rotulo: "Pix" },
            { valor: "cartao", rotulo: "Cartão" },
          ]}
        />
        <CampoPainel label="Código da Bruning do item" value={f.codigoErp} onChange={mudar("codigoErp")} dica="O id da cor/tamanho (aparece no editor do produto). Prefira um produto barato." />
        <CampoPainel label="Quantidade" inputMode="numeric" value={f.qtd} onChange={mudar("qtd")} />
      </div>
      <h3 className="mt-5 mb-2 text-sm font-semibold">Cliente de teste</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <CampoPainel label="Nome" value={f.nome} onChange={mudar("nome")} className="sm:col-span-2" />
        <CampoPainel label="CPF ou CNPJ" value={f.documento} onChange={mudar("documento")} dica="Sugestão: o CNPJ da própria loja." />
        <CampoPainel label="Telefone (opcional)" value={f.fone} onChange={mudar("fone")} />
        <CampoPainel label="CEP" inputMode="numeric" value={f.cep} onChange={mudar("cep")} />
        <CampoPainel label="Rua" value={f.logradouro} onChange={mudar("logradouro")} />
        <CampoPainel label="Número" value={f.numeroEnd} onChange={mudar("numeroEnd")} />
        <CampoPainel label="Complemento" value={f.complemento} onChange={mudar("complemento")} />
        <CampoPainel label="Bairro" value={f.bairro} onChange={mudar("bairro")} />
        <CampoPainel label="Cidade" value={f.cidade} onChange={mudar("cidade")} />
        <CampoPainel label="UF" value={f.uf} onChange={mudar("uf")} maxLength={2} />
      </div>

      {erro && (
        <p className="mt-4 text-sm font-medium text-danger" role="alert">
          {erro}
        </p>
      )}

      {previa && (
        <div className="tile mt-4 p-4 text-sm">
          <p className="font-semibold">O que vai para a Bruning</p>
          <ul className="mt-2 space-y-1 text-ink-2">
            {previa.venda.itens.map((i, k) => (
              <li key={k}>
                {i.qtdade} × {i.descricao_produto} (código {i.id_produto}) · {reaisTexto(i.vlr_unitario)}
              </li>
            ))}
            <li>Total: {reaisTexto(previa.venda.total_liquido)}</li>
            <li>
              Pagamento: {previa.venda.forma_pagto_site} · vendedor {previa.venda.id_representante}
            </li>
            <li>Observação: {previa.venda.obs}</li>
            {previa.estoque < 1 && <li className="font-medium text-warn">Atenção: este item está sem estoque na loja.</li>}
          </ul>
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-muted">Ver o JSON completo</summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-snow p-3 text-xs">{JSON.stringify(previa.venda, null, 2)}</pre>
          </details>
          <label className="mt-3 flex items-start gap-2">
            <input type="checkbox" checked={combinado} onChange={(e) => setCombinado(e.target.checked)} className="mt-0.5" />
            <span>Combinei este envio com a Bruning e sei que vira uma venda de verdade no JOB (a loja cancela depois).</span>
          </label>
        </div>
      )}

      {enviada && (
        <p className="mt-4 text-sm font-medium text-ok" role="status">
          Enviada. A Bruning respondeu: {enviada}. Use Consultar situação para ver a venda lá.
        </p>
      )}

      {situacao && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm" role="status">
          {situacao.venda ? (
            <>
              <span>
                Venda {f.numero} na Bruning: nº {situacao.venda.idVenda}
                {situacao.venda.totalCentavos !== null ? `, ${reais(situacao.venda.totalCentavos)}` : ""}
              </span>
              <Chip tom={situacao.venda.situacao === "CANCELADA" ? "warn" : situacao.venda.situacao === "EMITIDA" ? "red" : "info"}>{situacao.venda.situacao || "sem situação"}</Chip>
            </>
          ) : (
            <span>A venda {f.numero} não está na Bruning.</span>
          )}
        </div>
      )}
    </Gaveta>
  );
}
