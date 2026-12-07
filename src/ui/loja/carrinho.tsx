"use client";

/*
 * Carrinho da loja: o estado mora no servidor (Passo 16) e chega aqui já calculado
 * (preço do momento, estoque, cupom, frete). Este contexto só guarda a última resposta.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as acoes from "@/modules/pedidos/acoes-loja";
import type { RespostaCarrinho } from "@/modules/pedidos/acoes-loja";
import type { VisaoCarrinho } from "@/modules/pedidos/repositorio";

export type { VisaoCarrinho };
type Resultado = { ok: boolean; erro?: string; aviso?: string | null };

type Ctx = {
  visao: VisaoCarrinho | null;
  quantidade: number;
  ocupado: boolean;
  adicionar: (sku: string, qtd: number) => Promise<Resultado>;
  mudarQtd: (variacaoId: string, qtd: number) => Promise<Resultado>;
  remover: (variacaoId: string) => Promise<Resultado>;
  /** o checkout faz as próprias chamadas (com a escolha de frete e pagamento) e entrega a resposta aqui */
  receber: (v: VisaoCarrinho) => void;
  aberto: boolean;
  setAberto: (v: boolean) => void;
};

const CarrinhoCtx = createContext<Ctx | null>(null);
// carrinho do Passo 14, que ficava só no navegador: vai para o servidor uma vez e some daqui
const CHAVE_ANTIGA = "shopbike:carrinho:v2";

export function CarrinhoProvider({ children }: { children: React.ReactNode }) {
  const [visao, setVisao] = useState<VisaoCarrinho | null>(null);
  const [aberto, setAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let antigo: { sku: string; qtd: number }[] = [];
    try {
      const salvo = localStorage.getItem(CHAVE_ANTIGA);
      if (salvo) antigo = (JSON.parse(salvo) as { sku: string; qtd: number }[]).map((i) => ({ sku: String(i.sku), qtd: Number(i.qtd) || 1 }));
    } catch {}
    const pedido = antigo.length ? acoes.trazerCarrinhoDoNavegador(antigo).then((r) => r.visao) : acoes.lerCarrinho();
    pedido
      .then((v) => {
        setVisao(v);
        if (antigo.length) localStorage.removeItem(CHAVE_ANTIGA);
      })
      .catch(() => {});
  }, []);

  const rodar = useCallback(async (fn: () => Promise<RespostaCarrinho>): Promise<Resultado> => {
    setOcupado(true);
    try {
      const r = await fn();
      setVisao(r.visao);
      return { ok: r.ok, erro: r.erro, aviso: r.aviso };
    } catch {
      return { ok: false, erro: "Não conseguimos falar com a loja. Tente de novo." };
    } finally {
      setOcupado(false);
    }
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      visao,
      quantidade: visao?.quantidade ?? 0,
      ocupado,
      adicionar: async (sku, qtd) => {
        const r = await rodar(() => acoes.adicionarAoCarrinho(sku, qtd));
        if (r.ok) setAberto(true);
        return r;
      },
      mudarQtd: (variacaoId, qtd) => rodar(() => acoes.mudarQuantidade(variacaoId, qtd)),
      remover: (variacaoId) => rodar(() => acoes.tirarDoCarrinho(variacaoId)),
      receber: setVisao,
      aberto,
      setAberto,
    }),
    [visao, ocupado, aberto, rodar],
  );

  return <CarrinhoCtx.Provider value={value}>{children}</CarrinhoCtx.Provider>;
}

export function useCarrinho() {
  const ctx = useContext(CarrinhoCtx);
  if (!ctx) throw new Error("useCarrinho fora do CarrinhoProvider");
  return ctx;
}
