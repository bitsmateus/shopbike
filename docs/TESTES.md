# Testes automáticos

Dois grupos de testes, mais a verificação automática do GitHub.

| Comando | O que testa | Precisa de |
|---|---|---|
| `npm test` | Regras puras: parcelamento, nota do antifraude, sinais do e-mail, código do autenticador (vetores da RFC 6238), senha, criptografia, mapa de permissões | Nada |
| `npm run test:integracao` | Fluxos com PostgreSQL de verdade: login, bloqueio, autenticador, códigos de recuperação, computador lembrado, troca e redefinição de senha, convite, travas da equipe, permissões, auditoria | Banco de teste |

## Banco de teste

```bash
npm run test:banco
```

Sobe um PostgreSQL separado (porta 55432, dados só na memória) a partir do `docker-compose.dev.yml`. **Os testes de integração apagam todas as tabelas a cada execução**, por isso só rodam num banco com "teste" no nome; qualquer outro é recusado. Para usar outro banco: `TEST_DATABASE_URL=postgres://…/algum_teste`.

## Verificação no GitHub

A cada envio, o GitHub Actions (`.github/workflows/ci.yml`) roda: lint, tipos, testes de unidade, testes de integração com um PostgreSQL, build e, por fim, monta a imagem Docker de produção e confere que ela sobe saudável (`/api/saude`). O resultado aparece ao lado de cada commit (✓ ou ✗) e em **Actions** no repositório.

## Onde ficam

Ao lado do código que testam: `parcelamento.test.ts` junto de `parcelamento.ts`. Testes com banco terminam em `.integracao.test.ts`. Apoio comum em `src/test/`.

## Regra do projeto

Mudou uma regra de negócio (preço, parcela, frete, antifraude, estoque, pagamento, acesso)? O teste vem no mesmo commit. Antes de concluir: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:integracao` e `npm run build`.
