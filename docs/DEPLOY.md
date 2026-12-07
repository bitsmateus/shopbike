# Deploy no Easypanel

Como colocar a ShopBike no ar. **Ainda não há servidor:** a ShopBike vai contratar um servidor novo e, até lá, tudo roda local (`docs/RODAR-LOCAL.md`). Este guia vale para o servidor novo, com Easypanel. Sem Easypanel, o `docker-compose.yml` da raiz também sobe aplicação e banco em qualquer servidor com Docker. Cada passo do roteiro (`docs/ROTEIRO.md`) termina com um deploy na **homologação**; a **produção** só existe depois do login real do painel (Passo 3) e da aprovação da loja.

## Ambientes

| Ambiente | Para quê | Branch | Domínio |
|---|---|---|---|
| Homologação | Testar cada passo com a equipe | `claude/dreamy-cannon-07i47i` (por enquanto) | `homolog.shopbike.com.br` ou o domínio grátis do Easypanel |
| Produção | Loja de verdade | `main` (criada antes da virada) | `shopbike.com.br` |

## Homologação: primeira vez

1. **Projeto:** no Easypanel, crie o projeto `shopbike`.
2. **Serviço:** dentro dele, `+ Service` → **App** → nome `homolog`.
3. **Código (Source):** GitHub → repositório `bitsmateus/shopbike` → branch `claude/dreamy-cannon-07i47i` → caminho `/`.
   - Se o Easypanel ainda não vê o GitHub, conecte em Settings → GitHub.
4. **Build:** tipo **Dockerfile**, arquivo `Dockerfile`.
5. **Variáveis (Environment):**
   ```
   APP_AMBIENTE=homologacao
   HOMOLOG_USUARIO=shopbike
   HOMOLOG_SENHA=<uma senha forte, guarde no gerenciador de senhas>
   ```
6. **Volume (Mounts):** tipo Volume, nome `dados`, caminho **`/app/data`**. Sem isso, o que o editor da vitrine salva some a cada deploy.
7. **Domínio (Domains):** porta **3000**, HTTPS ligado.
   - Para testar já: use o domínio que o Easypanel oferece (`…easypanel.host`).
   - Para `homolog.shopbike.com.br`: crie no DNS um registro **A** `homolog` apontando para o IP da VPS. **[A CONFIRMAR]** quem administra o DNS da loja.
8. **Banco (Passo 2):** no mesmo projeto, `+ Service` → **Postgres** → nome `banco`, versão **16**. Copie a **Internal Connection URL** e cadastre no app `homolog`:
   ```
   DATABASE_URL=<Internal Connection URL do serviço banco>
   ```
   As migrações rodam sozinhas quando o app sobe. Sem `DATABASE_URL`, o app funciona e `/api/saude` mostra `"banco": "não configurado"`.
9. **Busca (Passo 15):** no mesmo projeto, `+ Service` → **App** → nome `busca`, imagem `getmeili/meilisearch:v1.60`, volume `busca` em **`/meili_data`**, variáveis `MEILI_ENV=production` e `MEILI_MASTER_KEY=<chave forte>`. Sem domínio público. No app `homolog`:
   ```
   MEILISEARCH_URL=http://<nome interno do serviço busca>:7700
   MEILISEARCH_CHAVE=<a mesma chave>
   ```
   O índice se monta sozinho quando o app sobe. Sem `MEILISEARCH_URL` (ou com a busca fora do ar) a loja busca no Postgres.
10. **Deploy:** clique em Deploy e acompanhe o log. O build leva de 2 a 4 minutos.
11. **Deploy automático:** ligue Auto Deploy, para cada envio ao GitHub publicar sozinho.

## Como saber se está no ar

- `https://<domínio>/api/saude` responde sem senha:
  ```json
  {"ok":true,"servico":"shopbike","ambiente":"homologacao","verificacoes":{"dados":"ok"}}
  ```
  Com o banco: `"banco": "ok"` e o número de migrações aplicadas.
  `ok: false` com status 503 diz qual verificação falhou (ex.: volume sem permissão, banco fora).
- No log do app: `banco.migrado` ao subir. Se aparecer `banco.aguardando` várias vezes e depois `banco.migracao_falhou`, a `DATABASE_URL` está errada ou o banco está fora; o app encerra e o Easypanel reinicia.
- O resto do site pede usuário e senha (os do passo 5).
- O Easypanel mostra o container como saudável: o Dockerfile tem `HEALTHCHECK` em `/api/saude`.

## Testar a imagem no seu computador (opcional)

Com Docker instalado, na pasta do projeto:

```bash
docker build -t shopbike .
```

```bash
docker run --rm -p 3000:3000 -v shopbike-dados:/app/data -e HOMOLOG_SENHA=teste shopbike
```

Abra http://localhost:3000 (usuário `shopbike`, senha `teste`).

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| Build falha em `npm ci` | `package-lock.json` desatualizado: rode `npm install` e envie o lock |
| `/api/saude` com `"dados": "pasta de dados sem permissão de escrita"` | Volume não montado em `/app/data` |
| Logo quebrada | Algum arquivo estático ficou atrás da senha: ver o `matcher` em `src/proxy.ts` |
| Log com `banco.migracao_falhou` e `password authentication failed` | `DATABASE_URL` com senha errada: copie de novo a Internal Connection URL |
| `"banco": "sem conexão com o banco"` | Serviço Postgres parado ou reiniciando |
| 401 em tudo | É a senha da homologação: confira `HOMOLOG_USUARIO` e `HOMOLOG_SENHA` |

## Mudança de servidor (provisório → servidor da ShopBike)

O mesmo repositório e o mesmo Dockerfile rodam em qualquer servidor com Docker (com ou sem Easypanel). Na mudança:

1. No servidor novo, criar o app como na "primeira vez", com as mesmas variáveis do `.env.example`.
2. Restaurar o banco (testado no Passo 2):
   ```bash
   pg_dump -U shopbike -d shopbike -Fc -f shopbike.dump
   ```
   ```bash
   pg_restore -U shopbike -d shopbike --no-owner shopbike.dump
   ```
   Ao subir, o app reconhece as migrações já aplicadas e não refaz nada.
3. Copiar o volume `/app/data` (enquanto a vitrine ainda usar arquivo) ou apontar para o mesmo bucket.
4. Trocar o DNS para o IP novo e conferir `/api/saude`.
5. Desligar a homologação provisória só depois de conferir tudo no servidor novo.
