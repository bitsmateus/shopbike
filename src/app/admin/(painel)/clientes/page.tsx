import type { Metadata } from "next";
import { connection } from "next/server";
import { exigirUsuario, pode } from "@/modules/auth";
import { exclusoesAbertas, lerFiltro, listarClientes, listarGrupos, resumoClientes } from "@/modules/clientes/painel";
import { numero } from "@/lib/format";
import { Cabecalho } from "@/ui/painel/ui";
import { ListaClientes } from "./lista";

export const metadata: Metadata = { title: "Clientes" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/*
 * Clientes (Passo 23): base real do banco. Filtros, ordem e página ficam na URL
 * (dá para mandar o link de uma lista para alguém da equipe).
 */
export default async function ClientesPage({ searchParams }: Props) {
  await connection();
  const u = await exigirUsuario();
  const filtro = lerFiltro(await searchParams);
  const hoje = new Date();
  const [lista, resumo, lgpd, grupos] = await Promise.all([listarClientes(filtro, hoje), resumoClientes(hoje), exclusoesAbertas(), listarGrupos()]);
  const nomeMes = hoje.toLocaleDateString("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" });
  return (
    <>
      <Cabecalho
        titulo="Clientes"
        kpis={[
          { icon: "users", rotulo: "Cadastrados", valor: numero(resumo.total) },
          { icon: "plus", rotulo: `Novos em ${nomeMes}`, valor: numero(resumo.novosNoMes) },
          { icon: "star", rotulo: "Aniversariantes da semana", valor: numero(resumo.aniversariantesSemana) },
        ]}
      />
      <ListaClientes
        dados={lista}
        filtro={filtro}
        grupos={grupos.map((g) => ({ id: g.id, nome: g.nome, descricao: g.descricao }))}
        lgpd={lgpd.map((s) => ({ id: s.id, clienteId: s.clienteId, nome: s.nome, criadoEm: s.criadoEm.toISOString() }))}
        podeExportar={pode(u.permissoes, "marketing")}
      />
    </>
  );
}
