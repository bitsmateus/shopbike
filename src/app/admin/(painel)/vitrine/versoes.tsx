"use client";

/* Versões da vitrine que já estiveram no ar (Passo 13): voltar a uma delas põe no rascunho, não publica. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import * as acoes from "@/modules/vitrine/acoes";
import type { VersaoVitrine } from "@/modules/vitrine/armazenamento";
import { useAviso } from "@/ui/painel/controles";
import { Botao, Card } from "@/ui/painel/ui";

const dataHora = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");

export function VersoesVitrine({ versoes }: { versoes: VersaoVitrine[] }) {
  const router = useRouter();
  const [pendente, comecar] = useTransition();
  const [qual, setQual] = useState("");
  const [erro, setErro] = useState("");
  const [restaurada, setRestaurada] = useState(false);
  const { avisar, aviso } = useAviso();
  if (!versoes.length) return null;
  const restaurar = (v: VersaoVitrine) => {
    if (!window.confirm(`Pôr no rascunho a versão ${v.publicadoEm ? `publicada em ${dataHora(v.publicadoEm)}` : "inicial"}? O rascunho atual é substituído; a loja só muda quando você publicar.`)) return;
    comecar(async () => {
      setQual(v.id);
      setErro("");
      const r = await acoes.restaurarVersao(v.id);
      setQual("");
      if (!r.ok) return setErro(r.erro);
      setRestaurada(true);
      avisar("Versão no rascunho. Confira no editor e publique.");
      router.refresh();
    });
  };
  return (
    <Card titulo="Versões que já estiveram no ar" className="mt-4">
      {aviso}
      {erro && (
        <p className="mb-3 text-sm text-danger" role="alert">
          {erro}
        </p>
      )}
      {restaurada && (
        <p className="mb-3 text-sm">
          A versão escolhida está no rascunho.{" "}
          <Link href="/admin/editor" className="font-semibold underline">
            Abrir o editor para conferir e publicar
          </Link>
        </p>
      )}
      <ul className="divide-y divide-line">
        {versoes.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{v.publicadoEm ? `Publicada em ${dataHora(v.publicadoEm)}` : "Versão inicial"}</span>
              <span className="text-sm text-muted">
                {v.publicadoPor ? `por ${v.publicadoPor} · ` : ""}no ar até {dataHora(v.substituidoEm)} · {v.paginas} página(s), {v.blocos} blocos
              </span>
            </span>
            <Botao tom="ghost" tamanho="card" disabled={pendente} onClick={() => restaurar(v)}>
              {qual === v.id ? "Restaurando…" : "Voltar para esta versão"}
            </Botao>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">Guardamos as 50 últimas. Voltar a uma versão põe ela no rascunho; a loja só muda quando alguém publicar.</p>
    </Card>
  );
}
