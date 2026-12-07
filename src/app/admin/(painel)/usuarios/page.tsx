import type { Metadata } from "next";
import { exigirUsuario } from "@/modules/auth";
import { PERMISSOES } from "@/modules/auth/permissoes";
import { listarPerfis, listarUsuarios } from "@/modules/usuarios/servico";
import { Cabecalho } from "@/ui/painel/ui";
import { TelaUsuarios } from "./tela";

export const metadata: Metadata = { title: "Usuários e perfis" };

export default async function UsuariosPage() {
  const eu = await exigirUsuario();
  const [usuarios, perfis] = await Promise.all([listarUsuarios(), listarPerfis()]);
  const ativos = usuarios.filter((u) => u.ativo);
  return (
    <>
      <Cabecalho
        titulo="Usuários e perfis"
        kpis={[
          { icon: "users", rotulo: "Usuários ativos", valor: `${ativos.length}` },
          { icon: "lock", rotulo: "Sem autenticador", valor: `${ativos.filter((u) => !u.totpAtivo).length}` },
          { icon: "shield", rotulo: "Perfis", valor: `${perfis.length}` },
        ]}
      />
      <TelaUsuarios
        eu={eu.id}
        usuarios={usuarios.map((u) => ({
          ...u,
          ultimoAcesso: u.ultimoAcesso?.toISOString() ?? null,
          criadoEm: u.criadoEm.toISOString(),
          bloqueado: Boolean(u.bloqueadoAte && u.bloqueadoAte > new Date()),
          bloqueadoAte: undefined,
        }))}
        perfis={perfis}
        permissoes={PERMISSOES.map((p) => ({ chave: p.chave, rotulo: p.rotulo }))}
      />
    </>
  );
}
