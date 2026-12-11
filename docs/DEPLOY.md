# Deploy: colocar a ShopBike no servidor

Como subir a loja no servidor da ShopBike (Passo 27). **Ainda não há servidor:** até ele chegar, tudo roda local (`docs/RODAR-LOCAL.md`).

O mesmo `docker-compose.yml` sobe tudo, no computador e no servidor:

| Serviço | O que é | Dados |
|---|---|---|
| `app` | a loja e o painel (Dockerfile da raiz) | volume `dados` (fotos, documentos do antifraude) |
| `banco` | PostgreSQL 16 | volume `banco` |
| `busca` | Meilisearch (sem porta aberta para fora; o índice se refaz sozinho) | volume `busca` |
| `backup` | cópia diária do banco e dos arquivos, conferida por restauração (`docs/OPERACAO.md`) | pasta `BACKUP_PASTA` |
| `https` | Caddy com certificado automático; só no servidor sem Easypanel (`docker-compose.https.yml`) | volume `certificados` |

**Ensaiado em 08/12/2026** num segundo ambiente isolado, em homologação e com HTTPS pelo Caddy. O backup do ambiente local (1.827 produtos, 67 tabelas) foi restaurado no "servidor" vazio e o app subiu sem refazer migração. O painel abriu com os mesmos usuários, e `verificar-ambiente.mjs` passou. Veja "Ensaio" no fim.

## Ambientes

| Ambiente | `APP_AMBIENTE` | Para quê | Domínio |
|---|---|---|---|
| Homologação | `homologacao` | testar com a equipe; pede senha; fora do Google; e-mail travado | `homolog.shopbike.com.br` |
| Produção | `producao` | loja de verdade | `shopbike.com.br` |

**[A CONFIRMAR]** quem administra o DNS de `shopbike.com.br`.

## 1. Preparar o servidor

- Linux com Docker e Docker Compose (o Easypanel já instala os dois). Recomendado: 4 GB de RAM, 2 vCPUs e 60 GB de disco.
- **Firewall:** abrir só as portas 22 (SSH), 80 e 443.
- **DNS:** registro **A** `homolog` (e depois `@` e `www`) apontando para o IP do servidor, *antes* de subir o HTTPS.
- **Cópia fora da máquina:** bucket privado do Cloudflare R2 e um token só dele (`docs/OPERACAO.md`, "Cópia fora do servidor"). O serviço `backup` envia sozinho depois de cada backup conferido.

## 2. Variáveis (`.env`)

Partir do `.env.example`: cada variável tem comentário. Os segredos são gerados uma vez e guardados no gerenciador de senhas da NX. Nunca vão para o Git, o chat ou o e-mail. Para gerar um:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

| Variável | Homologação | Produção |
|---|---|---|
| `APP_AMBIENTE` | `homologacao` | `producao` |
| `APP_URL` | `https://homolog.shopbike.com.br` | `https://shopbike.com.br` |
| `HOMOLOG_SENHA` | **obrigatória** (senão a loja fica aberta) | **vazia** |
| `LOJA_INDEXAVEL` | vazia | `sim` só na virada |
| `LOJA_COMPRAS` | vazia (vitrine, sem botão de compra) | `sim` só quando a ShopBike liberar as vendas |
| `EMAIL_PERMITIDOS` | e-mails da equipe (ex.: `@shopbike.com.br,fulano@gmail.com`) | não usada |
| `BANCO_SENHA`, `MEILI_CHAVE` | geradas (nunca as de exemplo) | geradas |
| `TOTP_CHAVE` | gerada | **a mesma** em toda mudança de servidor, senão ninguém passa do Google Authenticator |
| `ADMIN_EMAIL`, `ADMIN_SENHA_INICIAL` | só na 1ª subida, sem banco restaurado; apague depois | idem |
| `BACKUP_PASTA` | pasta local dos backups (disco persistente) | idem |
| `BACKUP_R2_CONTA`, `BACKUP_R2_BUCKET`, `BACKUP_R2_CHAVE_ID`, `BACKUP_R2_CHAVE_SECRETA` | do bucket de backup no R2 (pode ser o mesmo da produção, em outra pasta, ou um só da homologação) | **obrigatórias** (sem elas a saúde alerta) |
| `DOMINIO` | `homolog.shopbike.com.br` (só sem Easypanel) | `shopbike.com.br` |
| `SMTP_*` | as da loja (a trava acima protege os clientes) | obrigatórias |
| `BRUNING_ENVIAR_PEDIDOS` | vazia | `1` só depois das respostas da Bruning |
| `NX_CRM_LIGADO` | vazia | `1` com as etapas confirmadas |
| `META_CAPI_TESTE` | código de teste do Gerenciador de Eventos | vazia |
| `REDE_PV`, `REDE_TOKEN` | do sandbox da Rede | da produção (sem elas a saúde acusa "cartão desligado") |
| `REDE_AMBIENTE` | vazia (sandbox) | `producao` |
| `REDE_TOKEN_URL`, `REDE_API_URL` | vazias | vazias (só para testes) |
| `REDE_PARCELAS_ACIMA_12X` | vazia | `sim` só depois de a Rede confirmar no PV |

O próprio sistema confere essas regras. O resultado aparece em **Configurações › Sistema › Configuração do servidor** e nos `alertas` de `/api/saude`:

- homologação sem senha ou liberada para o Google;
- `APP_URL` sem https;
- senha do banco ou chave da busca de exemplo;
- produção sem e-mail;
- homologação mandando pedidos para a Bruning, leads para o CRM NX ou compras para a Meta sem código de teste.

**Trava de e-mail:** fora de `APP_AMBIENTE=producao`, e-mail só sai para os endereços de `EMAIL_PERMITIDOS`. Os outros ficam no log como `email.bloqueado`, sem o endereço. Assim, um banco restaurado com clientes de verdade não manda código de acesso, aviso de estoque nem troca para ninguém de fora.

## 3a. Subir com Docker (sem Easypanel): caminho ensaiado

```bash
git clone https://github.com/bitsmateus/shopbike.git && cd shopbike
```

```bash
cp .env.example .env && nano .env
```

```bash
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

O Caddy pede o certificado na primeira visita (o DNS já precisa apontar para o servidor). Para atualizar depois de um envio ao GitHub:

```bash
git pull && docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

## 3b. Subir no Easypanel

O Easypanel cuida do HTTPS. Não use o `docker-compose.https.yml`.

1. Projeto `shopbike` → `+ Service` → **Compose**. Fonte: GitHub `bitsmateus/shopbike`, branch `claude/dreamy-cannon-07i47i` (depois `main`), arquivo `docker-compose.yml`. Assim sobem os mesmos quatro serviços do ensaio, backup incluído.
2. **Environment:** as variáveis da seção 2.
3. **Domains:** o domínio no serviço `app`, porta **3000**, HTTPS ligado.
4. Deploy e acompanhar o log (o build leva de 2 a 4 minutos). Ligar o Auto Deploy.

Conferir no servidor: a versão do Easypanel e se a porta `PORTA` (3000) deve ficar fechada no firewall. Com o domínio no Easypanel, ela não precisa ficar aberta.

Alternativa sem Compose (serviços separados: App + Postgres + Meilisearch): funciona, mas fica sem o serviço `backup`. A saúde avisa "Backup diário não ligado", e o backup passa a ser o do próprio Easypanel, sem a conferência por restauração.

## 4. Primeira subida ou mudança com dados

- **Banco vazio (primeira vez):** com `ADMIN_EMAIL` e `ADMIN_SENHA_INICIAL`, o sistema cria o administrador ao subir. Depois do primeiro login, apague `ADMIN_SENHA_INICIAL`.
- **Já há dados (local ou servidor provisório):** restaurar antes de subir o app, como em `docs/OPERACAO.md` ("Mudança para o servidor novo"):

```bash
docker compose up -d banco
```

```bash
docker compose run --rm --no-deps -e CONFIRMAR=sim backup restaurar <data>
```

```bash
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

Copie para a `BACKUP_PASTA` do servidor novo os três arquivos do backup (`banco-`, `dados-` e `backup-<data>.sha256`), ou traga do R2 com `docker compose run --rm --no-deps backup baixar <data>` (com as `BACKUP_R2_*` no `.env`). Sem o `.sha256` conferindo, o restaurar se recusa.

## 5. Conferir

De qualquer computador, depois de cada deploy:

```bash
VERIFICAR_USUARIO=shopbike VERIFICAR_SENHA='<senha da homologação>' node scripts/verificar-ambiente.mjs https://homolog.shopbike.com.br
```

O script confere:

- saúde, banco, migrações e backup;
- certificado (validade e confiança) e redirecionamento de http para https;
- que a homologação pede senha e a produção não;
- vitrine, login do painel, sitemap e robots;
- os cabeçalhos de segurança;
- que a homologação está fora do Google.

Sai com código 1 se algo obrigatório falhar. A senha vai por variável, não pela linha de comando.

Também no navegador: entrar no painel (o mesmo Google Authenticator de antes, se restaurou) e abrir **Configurações › Sistema**.

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| Build falha em `npm ci` | `package-lock.json` desatualizado: rode `npm install` e envie o lock |
| `"dados": "pasta de dados sem permissão de escrita"` | volume não montado em `/app/data` |
| Log com `banco.migracao_falhou` e `password authentication failed` | `BANCO_SENHA` trocada depois de o banco existir (a senha fica gravada no volume na criação) |
| `"banco": "sem conexão com o banco"` | serviço Postgres parado ou reiniciando |
| 401 em tudo | senha da homologação: confira `HOMOLOG_USUARIO` e `HOMOLOG_SENHA` |
| Código do Google Authenticator recusado depois da mudança | `TOTP_CHAVE` diferente da do servidor antigo |
| Caddy sem certificado (`no such host`, `timeout` no log do `https`) | DNS ainda não aponta para o servidor, ou portas 80/443 fechadas |
| Cliente não recebeu e-mail na homologação | trava de e-mail: inclua o endereço em `EMAIL_PERMITIDOS` |
| Logo quebrada | arquivo estático atrás da senha: ver o `matcher` em `src/proxy.ts` |

## Ensaio (08/12/2026)

Num segundo projeto do Docker (`-p shopbike-servidor`), com `.env` próprio:

- homologação, senha, banco e busca com segredos novos;
- `DOMINIO=localhost`, com o certificado local do Caddy.

Passos e resultado:

1. `backup.sh agora` no ambiente local: 67 tabelas, 7.147 linhas, conferido.
2. No "servidor": `up -d banco`, depois `restaurar` (sha256 ok, 23 migrações), depois subir tudo com o `docker-compose.https.yml`. O app ficou sem porta aberta, só o Caddy em 443.
3. `verificar-ambiente.mjs`:
   - saúde ok;
   - 308 de http para https;
   - 401 sem senha;
   - vitrine, login, sitemap e robots em 200;
   - cabeçalhos de segurança presentes;
   - robots com `Disallow: /`.
4. Painel com os 1.827 produtos e os 3 usuários; cookie de sessão `Secure`.
5. "Esqueci a senha" com o e-mail do administrador: `email.bloqueado` no log, nada enviado.
6. A mesma homologação subida sem `HOMOLOG_SENHA`: a saúde e o script apontaram "Homologação sem senha", e o script saiu com código 1.

O ambiente do ensaio foi apagado em seguida (`down -v`).
