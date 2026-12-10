import { access, constants } from "node:fs/promises";
import path from "node:path";
import { banco } from "@/db";
import { chaveConfigurada } from "@/modules/auth/cripto";
import { smtpConfigurado } from "@/modules/email";
import { conferirConfiguracao } from "@/modules/sistema/configuracao";
import { backupConfigurado, HORAS_ATRASO, lerUltimoBackup, situacaoDaCopia, situacaoDoBackup } from "@/modules/sistema/backup";

/*
 * Verificação de saúde para o Easypanel e o monitor de uptime.
 * 200 = tudo certo; 503 = alguma dependência falhou (o corpo diz qual).
 * Não expõe dados pessoais nem segredos.
 *
 * "alertas" lista o que precisa de atenção sem derrubar o site (backup atrasado, erros recentes).
 * O monitor externo confere duas coisas: status 200 (site no ar) e "alertas":[] (nada pendente).
 */
export async function GET() {
  const verificacoes: Record<string, string> = {};
  const alertas: string[] = [];
  const detalhes: Record<string, unknown> = {};

  // pasta de dados da vitrine (volume persistente no Easypanel)
  const pasta = path.resolve(/* turbopackIgnore: true */ process.env.VITRINE_DADOS_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data"));
  try {
    await access(pasta, constants.W_OK);
    verificacoes.dados = "ok";
  } catch {
    verificacoes.dados = "pasta de dados sem permissão de escrita";
  }

  // banco de dados (obrigatório desde o Passo 3: o login depende dele)
  const b = banco();
  if (!b) {
    verificacoes.banco = "não configurado (DATABASE_URL)";
  } else {
    const inicio = Date.now();
    try {
      const [{ total }] = await b.sql<{ total: number }[]>`select count(*)::int as total from drizzle.__drizzle_migrations`;
      verificacoes.banco = "ok";
      detalhes.banco = { migracoes: total, ms: Date.now() - inicio };
      const [{ erros }] = await b.sql<{ erros: number }[]>`select count(*)::int as erros from erro_sistema where not resolvido and ultima_vez > now() - interval '1 hour'`;
      detalhes.errosUltimaHora = erros;
      if (erros > 0) alertas.push(`${erros} ${erros === 1 ? "erro" : "erros"} do sistema na última hora`);
    } catch {
      verificacoes.banco = "sem conexão com o banco";
    }
  }

  // chave do autenticador: sem ela ninguém passa da 2ª etapa do login
  verificacoes.autenticador = chaveConfigurada() ? "ok" : "TOTP_CHAVE ausente ou inválida";
  // e-mail não derruba a saúde (o painel funciona sem), mas aparece aqui
  detalhes.email = smtpConfigurado() ? "configurado" : "não configurado (esqueci a senha não envia)";

  // backup diário (serviço "backup" do docker-compose)
  if (backupConfigurado()) {
    const ultimo = await lerUltimoBackup();
    const sit = situacaoDoBackup(ultimo);
    const copia = situacaoDaCopia(ultimo);
    detalhes.backup = { estado: sit.estado, horas: sit.horas, conferido: ultimo?.conferido ?? false, backup: ultimo?.backup ?? null, foraDoServidor: copia };
    if (copia === "falhou") alertas.push("a cópia do último backup não chegou ao R2");
    if (copia === "desligada" && process.env.APP_AMBIENTE === "producao") alertas.push("backup sem cópia fora do servidor (BACKUP_R2_*)");
    if (sit.estado === "sem_backup") alertas.push("nenhum backup feito ainda");
    if (sit.estado === "nao_conferido") alertas.push("o último backup não passou na conferência");
    if (sit.estado === "atrasado") alertas.push(`último backup há ${sit.horas} h (máximo ${HORAS_ATRASO} h)`);
  }

  // configuração do servidor (senha da homologação, https, valores de exemplo): avisa, não derruba
  const config = conferirConfiguracao(process.env);
  if (config.length) alertas.push(...config.map((c) => `configuração: ${c.texto}`));

  const ok = Object.values(verificacoes).every((v) => v === "ok");
  return Response.json(
    {
      ok,
      servico: "shopbike",
      versao: process.env.APP_VERSAO || "dev",
      ambiente: process.env.APP_AMBIENTE || "local",
      hora: new Date().toISOString(),
      verificacoes,
      ...detalhes,
      alertas,
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
