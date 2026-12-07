import type { Metadata } from "next";
import { clientes } from "@/mock/painel";
import { numero } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { ListaClientes } from "./lista";

export const metadata: Metadata = { title: "Clientes" };

const dd = (n: number) => String(n).padStart(2, "0");

/** Datas "dd/mm" dos próximos 7 dias (hoje incluso), para contar aniversariantes da semana. */
function diasDaSemana(hoje: Date) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(hoje);
    d.setDate(hoje.getDate() + i);
    return `${dd(d.getDate())}/${dd(d.getMonth() + 1)}`;
  });
}

// TODO(Passo 23, docs/ROTEIRO.md): contagens vêm do banco quando a tela de clientes ler o Postgres.
export default function ClientesPage() {
  const hoje = new Date();
  const mesAtual = `${dd(hoje.getMonth() + 1)}/${hoje.getFullYear()}`;
  const nomeMes = hoje.toLocaleDateString("pt-BR", { month: "long" });
  const semana = diasDaSemana(hoje);
  return (
    <>
      <Cabecalho
        titulo="Clientes"
        kpis={[
          { icon: "users", rotulo: "Cadastrados", valor: numero(clientes.length) },
          { icon: "plus", rotulo: `Novos em ${nomeMes}`, valor: numero(clientes.filter((c) => c.desde === mesAtual).length) },
          { icon: "star", rotulo: "Aniversariantes da semana", valor: numero(clientes.filter((c) => semana.includes(c.aniversario)).length) },
        ]}
      />
      <ListaClientes />
    </>
  );
}
