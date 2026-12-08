#!/usr/bin/env node
/*
 * Teste da virada (Passo 28): visita cada endereço da loja antiga na loja nova e confere o 301.
 *
 *   node scripts/verificar-redirecionamentos.mjs https://homolog.shopbike.com.br sitemap.xml.gz
 *
 * A lista vem do sitemap da Climba (.xml ou .xml.gz) ou do CSV exportado em
 * Catálogo › Endereços da Climba (primeira coluna). Homologação com senha: VERIFICAR_USUARIO e
 * VERIFICAR_SENHA por variável de ambiente. Só faz GET; 8 de cada vez.
 *
 * Conta: 301 com destino que abre (200) = certo · 302 = provisório · 404/erro = falha.
 * Sai com código 1 se houver falha (ou provisório, com VERIFICAR_SEM_PROVISORIO=1, para o dia da virada).
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const [alvo, arquivo] = process.argv.slice(2);
if (!alvo || !arquivo) {
  console.error("Uso: node scripts/verificar-redirecionamentos.mjs <https://loja-nova> <sitemap.xml[.gz] | enderecos.csv>");
  process.exit(2);
}
const base = new URL(alvo);
const auth = process.env.VERIFICAR_USUARIO && process.env.VERIFICAR_SENHA ? { Authorization: "Basic " + Buffer.from(`${process.env.VERIFICAR_USUARIO}:${process.env.VERIFICAR_SENHA}`).toString("base64") } : {};

let bruto = readFileSync(arquivo);
if (bruto[0] === 0x1f && bruto[1] === 0x8b) bruto = gunzipSync(bruto);
const texto = bruto.toString("utf8").replace(/^﻿/, "");
const caminhos = /<loc>/i.test(texto)
  ? [...texto.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => new URL(m[1]).pathname)
  : texto.split(/\r?\n/).slice(1).map((l) => l.split(";")[0].replace(/^"|"$/g, "")).filter((c) => c.startsWith("/"));
const lista = [...new Set(caminhos)].filter((c) => c !== "/");
console.log(`Conferindo ${lista.length} endereços antigos em ${base.origin}\n`);

const res = { certo: 0, provisorio: 0, pagina: 0, falha: [] };
const destinos = new Map();

async function pegar(caminho) {
  const r = await fetch(new URL(caminho, base), { headers: auth, redirect: "manual", signal: AbortSignal.timeout(20_000) });
  await r.arrayBuffer().catch(() => {});
  return r;
}

async function conferir(c) {
  try {
    const r = await pegar(c);
    const destino = r.headers.get("location");
    if (r.status === 200) return res.pagina++; // página do editor com o mesmo endereço
    // 308 = redirecionamento permanente do Next (páginas); o Google trata igual ao 301
    if ((r.status === 301 || r.status === 308) && destino) {
      const d = new URL(destino, base);
      const chave = d.pathname + d.search;
      if (!destinos.has(chave)) destinos.set(chave, pegar(chave).then((x) => x.status));
      const st = await destinos.get(chave);
      if (st === 200) return res.certo++;
      return res.falha.push(`${c} → 301 ${chave} → ${st}`);
    }
    if (r.status === 302) return res.provisorio++;
    res.falha.push(`${c} → ${r.status}`);
  } catch (e) {
    res.falha.push(`${c} → ${e.message}`);
  }
}

const inicio = Date.now();
let i = 0;
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (i < lista.length) await conferir(lista[i++]);
  }),
);

const pct = (n) => `${((n / lista.length) * 100).toFixed(1)}%`;
console.log(`  ✓ 301 definitivo:     ${res.certo} (${pct(res.certo)})`);
console.log(`  ✓ mesma página:       ${res.pagina}`);
console.log(`  ! 302 provisório:     ${res.provisorio} (${pct(res.provisorio)})`);
console.log(`  ✗ falha:              ${res.falha.length}`);
for (const f of res.falha.slice(0, 40)) console.log(`      ${f}`);
if (res.falha.length > 40) console.log(`      … e mais ${res.falha.length - 40}`);
console.log(`\n${((Date.now() - inicio) / 1000).toFixed(1)} s`);
const reprova = res.falha.length > 0 || (process.env.VERIFICAR_SEM_PROVISORIO === "1" && res.provisorio > 0);
process.exit(reprova ? 1 : 0);
