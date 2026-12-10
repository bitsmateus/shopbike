/*
 * Conferência da configuração do servidor (Passo 27). Pura: recebe as variáveis de ambiente.
 * Aparece nos "alertas" de /api/saude e na tela Sistema. Não derruba o site (não vira 503):
 * serve para a NX ver na hora do deploy o que ficou errado. Nunca mostra o valor de um segredo.
 */
import { ambiente, listaPermitidos } from "@/modules/email/regras";

type Env = Record<string, string | undefined>;
export type ProblemaConfig = { nivel: "erro" | "aviso"; texto: string };

const AMBIENTES = ["local", "homologacao", "producao"];
// valores de exemplo do docker-compose.yml / .env.example: no servidor, precisam ser trocados
const SENHA_BANCO_PADRAO = ":shopbike-local@";
const CHAVE_BUSCA_PADRAO = "shopbike-local-chave-da-busca";

export function conferirConfiguracao(env: Env): ProblemaConfig[] {
  const amb = ambiente(env);
  const p: ProblemaConfig[] = [];
  const erro = (texto: string) => p.push({ nivel: "erro", texto });
  const aviso = (texto: string) => p.push({ nivel: "aviso", texto });

  if (!AMBIENTES.includes(amb)) {
    erro(`APP_AMBIENTE "${amb}" desconhecido (use local, homologacao ou producao)`);
    return p;
  }
  if (amb === "local") return p;

  // homologação e produção: servidor de verdade, na internet
  if (!(env.APP_URL ?? "").startsWith("https://")) erro("APP_URL sem https:// (links dos e-mails e cookies seguros)");
  if ((env.DATABASE_URL ?? "").includes(SENHA_BANCO_PADRAO)) erro("Senha do banco é a de exemplo (BANCO_SENHA)");
  if (env.MEILISEARCH_CHAVE === CHAVE_BUSCA_PADRAO) erro("Chave da busca é a de exemplo (MEILI_CHAVE)");
  if (!env.BACKUP_PASTA) aviso("Backup diário não ligado (serviço backup e BACKUP_PASTA)");

  if (amb === "homologacao") {
    if (!env.HOMOLOG_SENHA) erro("Homologação sem senha: o site está aberto ao público (HOMOLOG_SENHA)");
    if (env.LOJA_INDEXAVEL === "sim") erro("Homologação liberada para o Google (LOJA_INDEXAVEL)");
    if (listaPermitidos(env).includes("*")) aviso("E-mail liberado para qualquer endereço na homologação (EMAIL_PERMITIDOS=*)");
    if (env.BRUNING_ENVIAR_PEDIDOS === "1") aviso("Homologação enviando pedidos para a Bruning (BRUNING_ENVIAR_PEDIDOS)");
    if (env.NX_CRM_LIGADO === "1") aviso("Homologação enviando leads e vendas ao CRM NX (NX_CRM_LIGADO)");
    if (env.META_CAPI_TOKEN && !env.META_CAPI_TESTE) aviso("Homologação mandando compras à Meta sem código de teste (META_CAPI_TESTE)");
    if (env.REDE_AMBIENTE === "producao") aviso("Homologação cobrando cartões de verdade na Rede (REDE_AMBIENTE=producao)");
  }

  if (amb === "producao") {
    if (env.HOMOLOG_SENHA) aviso("Senha da homologação ligada na produção (HOMOLOG_SENHA): a loja pede senha a todos");
    if (env.LOJA_INDEXAVEL !== "sim") aviso("Loja fora do Google (LOJA_INDEXAVEL): ligar na virada");
    if (!(env.SMTP_HOST && env.SMTP_USUARIO && env.SMTP_SENHA)) erro("E-mail não configurado (SMTP_*): clientes não recebem códigos nem avisos");
    if (env.META_CAPI_TESTE) aviso("Código de teste da Meta ligado na produção (META_CAPI_TESTE)");
    // cartão pela Rede (Passo 17)
    if (!(env.REDE_PV && env.REDE_TOKEN)) erro("Cartão desligado (REDE_PV e REDE_TOKEN): a loja não aceita cartão");
    else if (env.REDE_AMBIENTE !== "producao") erro("Rede no sandbox na produção (REDE_AMBIENTE=producao)");
    if (env.REDE_API_URL || env.REDE_TOKEN_URL) erro("Endereço da Rede trocado (REDE_API_URL e REDE_TOKEN_URL são só para testes)");
  }

  if (env.ADMIN_SENHA_INICIAL) aviso("ADMIN_SENHA_INICIAL ainda definida: apague depois do primeiro acesso");
  return p;
}
