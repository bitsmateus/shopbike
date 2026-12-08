#!/usr/bin/env node
/*
 * Conferência de um ambiente no ar (Passo 27): rode depois de cada deploy e na virada.
 *
 *   node scripts/verificar-ambiente.mjs https://homolog.shopbike.com.br
 *
 * Homologação com senha: passe usuário e senha por variável de ambiente (nunca na linha de comando,
 * para não ficarem no histórico do terminal):
 *
 *   VERIFICAR_USUARIO=shopbike VERIFICAR_SENHA=... node scripts/verificar-ambiente.mjs https://...
 *
 * Só faz GET em páginas públicas; não cria nada, não loga e não guarda resposta.
 * Sai com código 1 se algum item obrigatório falhar (dá para usar em script de deploy).
 * VERIFICAR_INSEGURO=1 aceita certificado não confiável (só para teste local com Caddy em localhost).
 */
import tls from "node:tls";

const alvo = process.argv[2];
if (!alvo || !/^https?:\/\//.test(alvo)) {
  console.error("Uso: node scripts/verificar-ambiente.mjs <https://endereço>");
  process.exit(2);
}
if (process.env.VERIFICAR_INSEGURO === "1") process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const base = new URL(alvo);
const usuario = process.env.VERIFICAR_USUARIO;
const senha = process.env.VERIFICAR_SENHA;
const auth = usuario && senha ? { Authorization: "Basic " + Buffer.from(`${usuario}:${senha}`).toString("base64") } : {};

let falhas = 0;
let avisos = 0;
const ok = (t) => console.log(`  ✓ ${t}`);
const falha = (t) => (falhas++, console.log(`  ✗ ${t}`));
const aviso = (t) => (avisos++, console.log(`  ! ${t}`));

async function pegar(caminho, { comSenha = true, redirect = "manual", origem = base } = {}) {
  const inicio = Date.now();
  const r = await fetch(new URL(caminho, origem), { headers: comSenha ? auth : {}, redirect, signal: AbortSignal.timeout(15_000) });
  const corpo = await r.text();
  return { r, corpo, ms: Date.now() - inicio };
}

function diasDoCertificado(host, porta) {
  return new Promise((resolve) => {
    const s = tls.connect({ host, port: porta, servername: host, rejectUnauthorized: false }, () => {
      const c = s.getPeerCertificate();
      const autorizado = s.authorized;
      s.end();
      resolve(c?.valid_to ? { dias: Math.floor((new Date(c.valid_to).getTime() - Date.now()) / 86_400_000), autorizado, erro: s.authorizationError } : null);
    });
    s.on("error", () => resolve(null));
    s.setTimeout(10_000, () => (s.destroy(), resolve(null)));
  });
}

console.log(`Conferindo ${base.origin}\n`);

// 1. saúde
console.log("Saúde (/api/saude)");
let ambiente = "?";
try {
  const { r, corpo, ms } = await pegar("/api/saude", { comSenha: false });
  const s = JSON.parse(corpo);
  ambiente = s.ambiente;
  if (r.status === 200 && s.ok) ok(`no ar (${ms} ms) · ambiente ${s.ambiente} · versão ${s.versao}`);
  else falha(`status ${r.status}: ${JSON.stringify(s.verificacoes)}`);
  for (const [k, v] of Object.entries(s.verificacoes ?? {})) (v === "ok" ? ok : falha)(`${k}: ${v}`);
  if (s.banco) ok(`${s.banco.migracoes} migrações aplicadas`);
  if (s.backup) (s.backup.estado === "ok" ? ok : aviso)(`backup: ${s.backup.estado}${s.backup.horas != null ? ` (há ${s.backup.horas} h)` : ""}`);
  else aviso("backup diário não ligado");
  for (const a of s.alertas ?? []) (a.startsWith("configuração:") && /sem senha|Google \(|https|exemplo/.test(a) ? falha : aviso)(a);
} catch (e) {
  falha(`sem resposta: ${e.message}`);
}

// 2. HTTPS
console.log("\nHTTPS");
if (base.protocol !== "https:") {
  (ambiente === "local" ? aviso : falha)("endereço sem https");
} else {
  const cert = await diasDoCertificado(base.hostname, Number(base.port || 443));
  if (!cert) falha("não deu para ler o certificado");
  else {
    (cert.autorizado ? ok : process.env.VERIFICAR_INSEGURO === "1" ? aviso : falha)(cert.autorizado ? "certificado confiável" : `certificado não confiável (${cert.erro})`);
    // a autoridade local do Caddy (teste em localhost) emite certificados de 12 h
    (cert.dias > 14 ? ok : cert.dias > 0 || !cert.autorizado ? aviso : falha)(`certificado vale mais ${cert.dias} dias`);
  }
  try {
    const http = new URL(base);
    http.protocol = "http:";
    http.port = process.env.VERIFICAR_PORTA_HTTP ?? "";
    const { r } = await pegar("/api/saude", { comSenha: false, origem: http });
    const destino = r.headers.get("location") ?? "";
    (r.status >= 300 && r.status < 400 && destino.startsWith("https://") ? ok : falha)(`http:// redireciona para https:// (${r.status})`);
  } catch {
    aviso("http:// não respondeu (porta 80 fechada?)");
  }
}

// 3. senha da homologação
console.log("\nAcesso");
try {
  const { r } = await pegar("/", { comSenha: false });
  if (ambiente === "homologacao") (r.status === 401 ? ok : falha)(`sem senha a loja ${r.status === 401 ? "pede senha (401)" : `abre (${r.status})`}`);
  else if (ambiente === "producao") (r.status === 200 ? ok : falha)(`loja aberta ao público (${r.status})`);
  else ok(`loja sem senha responde ${r.status}`);
} catch (e) {
  falha(`loja sem resposta: ${e.message}`);
}
if (ambiente === "homologacao" && !auth.Authorization) aviso("sem VERIFICAR_USUARIO/VERIFICAR_SENHA: as páginas abaixo vão dar 401");

// 4. páginas, cabeçalhos e robots
const paginas = [
  ["/", "vitrine"],
  ["/admin/login", "login do painel"],
  ["/sitemap.xml", "sitemap"],
  ["/robots.txt", "robots.txt"],
];
let robots = null;
for (const [caminho, nome] of paginas) {
  try {
    const { r, corpo, ms } = await pegar(caminho);
    if (caminho === "/robots.txt" && r.status === 200) robots = corpo;
    (r.status === 200 ? (ms > 3000 ? aviso : ok) : falha)(`${nome}: ${r.status} em ${ms} ms`);
    if (caminho === "/") {
      const h = r.headers;
      const faltam = ["strict-transport-security", "x-content-type-options", "x-frame-options", "referrer-policy"].filter((k) => !h.get(k));
      (faltam.length ? falha : ok)(faltam.length ? `cabeçalhos de segurança faltando: ${faltam.join(", ")}` : "cabeçalhos de segurança");
      if (h.get("x-powered-by")) aviso("x-powered-by exposto");
    }
  } catch (e) {
    falha(`${nome}: ${e.message}`);
  }
}

console.log("\nGoogle");
const bloqueado = /Disallow:\s*\/\s*$/m.test(robots) && !/Allow:\s*\/\s*$/m.test(robots);
if (robots === null) falha("não deu para ler o robots.txt");
else if (ambiente === "producao") (bloqueado ? aviso : ok)(bloqueado ? "loja fora do Google (LOJA_INDEXAVEL): ligar na virada" : "loja liberada para o Google");
else (bloqueado ? ok : falha)(bloqueado ? "fora do Google (robots: Disallow /)" : "homologação liberada para o Google!");

console.log(`\n${falhas ? `✗ ${falhas} ${falhas === 1 ? "falha" : "falhas"}` : "✓ tudo certo"}${avisos ? ` · ${avisos} ${avisos === 1 ? "aviso" : "avisos"}` : ""}`);
process.exit(falhas ? 1 : 0);
