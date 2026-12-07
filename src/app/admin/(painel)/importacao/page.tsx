import type { Metadata } from "next";
import { importacoes } from "@/mock/painel";
import { cn, numero } from "@/lib/format";
import { Icon, type IconName } from "@/ui/icons";
import { Cabecalho, Card, Chip, Vazio } from "@/ui/painel/ui";
import { AcaoEntrada, BaixarErros, ListaExportar } from "./acoes";

export const metadata: Metadata = { title: "Importação e exportação" };

const entradas: [IconName, string, string, string][] = [
  ["doc", "Produtos e variações", "Planilha XLSX no modelo ShopBike", "Baixar modelo"],
  ["imagem", "Fotos em lote", "ZIP com fotos nomeadas pelo código (CODIGO-1.jpg)", "Ver regra de nomes"],
  ["tag", "Tags e etiquetas", "XLSX com código e tags", "Baixar modelo"],
  ["users", "Clientes", "XLSX com nome, CPF, e-mail e telefone", "Baixar modelo"],
];

// TODO(passo 12): histórico de importações e contagem de fotos lidos do banco.
export default function ImportacaoPage() {
  const ultima = importacoes.at(0);
  const errosPeriodo = importacoes.reduce((s, i) => s + i.erros, 0);
  return (
    <>
      <Cabecalho
        titulo="Importação e exportação"
        kpis={[
          { icon: "box", rotulo: "Última importação", valor: ultima ? `${numero(ultima.ok)} importados` : "—" },
          { icon: "alert", rotulo: "Erros (últimos 7 dias)", valor: numero(errosPeriodo) },
          { icon: "imagem", rotulo: "Fotos processadas", valor: numero(0) },
        ]}
      />
      <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
        <Card titulo="Importar">
          <label className="grid cursor-pointer place-items-center rounded-[var(--radius-card)] border-2 border-dashed border-line-2 bg-snow p-8 text-center hover:bg-white">
            <span>
              <span className="mx-auto grid size-14 place-items-center rounded-full bg-ink text-white">
                <Icon name="arrowUp" />
              </span>
              <span className="mt-3 block font-semibold">Arraste a planilha ou o ZIP de fotos</span>
              <span className="text-sm text-muted">XLSX até 50 MB · ZIP até 2 GB · processamento em segundo plano, sem travar o painel</span>
            </span>
            <input type="file" className="sr-only" />
          </label>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {entradas.map(([i, t, d, a]) => (
              <li key={t} className="tile flex gap-3 p-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white ring-1 ring-line">
                  <Icon name={i} className="size-4" />
                </span>
                <span className="text-sm">
                  <span className="block font-semibold">{t}</span>
                  <span className="text-muted">{d}</span>
                  <span className="block">
                    <AcaoEntrada rotulo={a} />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card titulo="Exportar">
          <ListaExportar />
        </Card>
      </div>

      <Card titulo="Histórico" className="mt-4 overflow-hidden">
        {importacoes.length === 0 ? (
          <Vazio icone="doc" titulo="Nenhuma importação ainda" texto="Planilhas e ZIPs de fotos enviados aparecem aqui, com o andamento e os erros." />
        ) : (
        <div className="-mx-4 overflow-x-auto">
          <table className="tabela min-w-[820px]">
            <thead>
              <tr>
                <th>Arquivo</th>
                <th>Tipo</th>
                <th>Quando</th>
                <th>Progresso</th>
                <th className="text-right">Erros</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {importacoes.map((i) => {
                const processando = i.status === "Processando";
                const comErros = !processando && i.erros > 0;
                const feitos = i.ok + i.erros;
                return (
                  <tr key={i.arquivo}>
                    <td className="font-semibold">{i.arquivo}</td>
                    <td>{i.tipo}</td>
                    <td className="tabular">{i.quando}</td>
                    <td className="w-56">
                      {/* barra com trecho âmbar proporcional aos erros */}
                      <div role="progressbar" aria-valuenow={feitos} aria-valuemin={0} aria-valuemax={i.linhas} aria-label={`${i.arquivo}: ${numero(feitos)} de ${numero(i.linhas)}`} className="flex h-2 overflow-hidden rounded-full bg-fundo-painel">
                        <span className={cn("h-full", processando ? "bg-info" : "bg-ok")} style={{ width: `${i.linhas ? (i.ok / i.linhas) * 100 : 0}%` }} />
                        <span className="h-full bg-warn-400" style={{ width: `${i.linhas ? (i.erros / i.linhas) * 100 : 0}%` }} />
                      </div>
                      <span className="text-xs text-muted tabular">
                        {numero(feitos)} de {numero(i.linhas)}
                      </span>
                    </td>
                    <td className="text-right">{i.erros > 0 ? <BaixarErros qtd={i.erros} arquivo={i.arquivo} /> : <span className="text-muted">0</span>}</td>
                    <td>
                      <Chip tom={processando ? "info" : comErros ? "warn" : "ok"}>{processando ? "Processando" : comErros ? "Concluída com erros" : "Concluída"}</Chip>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        )}
      </Card>
    </>
  );
}
