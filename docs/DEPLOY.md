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

## 3b. Subir no Easypanel (branch `main`, deploy automático)

O Easypanel cuida do HTTPS. Não use o `docker-compose.https.yml`. O serviço é do tipo **Compose** e sobe os mesmos quatro serviços do ensaio (`app`, `banco`, `busca`, `backup`).

**Como o deploy automático funciona:** cada envio para a `main` roda a verificação do GitHub Actions (lint, tipos, testes e a imagem Docker). Só com tudo verde o passo **Implantar no Easypanel** chama o *Deployment Trigger* do serviço, e o Easypanel roda `docker compose up --build -d`. Envio com teste quebrado nunca chega ao servidor. As outras branches só são verificadas.

### Passo 1. Pasta dos backups no servidor (uma vez, por SSH)

```bash
mkdir -p /opt/shopbike/backups
```

Ela fica fora da pasta do código: o Easypanel pode refazer a pasta do código a cada deploy.

### Passo 2. Projeto e serviço

1. Easypanel → **Criar Projeto** → nome `shopbike`.
2. Dentro do projeto: **+ Serviço** → **Compose** → nome `loja`.
3. Aba **Fonte** → **Git**:
   - **URL do repositório:** `https://github.com/bitsmateus/shopbike.git` (público; se virar privado, cadastre a chave SSH do serviço no GitHub como *deploy key* só de leitura);
   - **Branch:** `main`;
   - **Build Path:** `/`;
   - **Arquivo Docker Compose:** `docker-compose.yml`.
4. Salvar. **Não** clique em Implantar ainda.

### Passo 3. Variáveis (aba Ambiente)

O Easypanel já traz o `.env.example` no editor. **Ligue "Criar arquivo .env"** (sem isso o Compose não lê as variáveis). Preencha, para a homologação:

| Variável | Valor |
|---|---|
| `APP_AMBIENTE` | `homologacao` |
| `APP_URL` | `https://` + o domínio do passo 4 |
| `HOMOLOG_SENHA` | uma senha (o site inteiro pede usuário `shopbike` e esta senha) |
| `LOJA_COMPRAS` | **vazia** (vitrine, sem botão de compra) |
| `LOJA_INDEXAVEL` | vazia |
| `BANCO_SENHA`, `MEILI_CHAVE` | geradas (comando da seção 2), nunca as de exemplo. Preencha **antes** do primeiro Implantar: o banco grava a senha na criação do volume |
| `TOTP_CHAVE` | **a mesma do `.env` do computador** (os dados vêm de lá; outra chave invalida o Google Authenticator de todos) |
| `BACKUP_PASTA` | `/opt/shopbike/backups` |
| `EMAIL_PERMITIDOS` e `SMTP_*` | e-mails da equipe e o SMTP da loja |
| `BRUNING_ENVIAR_PEDIDOS`, `NX_CRM_LIGADO`, `REDE_*` | vazias |
| `ADMIN_EMAIL`, `ADMIN_SENHA_INICIAL` | vazias (os usuários vêm no backup) |

Segredos só no Easypanel e no gerenciador de senhas: nunca no Git, no chat ou no e-mail.

### Passo 4. Domínio (aba Domínios)

**+ Adicionar domínio**:
- **Host:** o domínio provisório que o Easypanel sugere (`…easypanel.host`) ou `homolog.shopbike.com.br` (o DNS precisa ter um registro A apontando para o IP do servidor);
- **Serviço:** `app`;
- **Porta:** `3000`;
- **HTTPS:** ligado.

Use o mesmo endereço no `APP_URL`. O `docker-compose.yml` não publica porta nenhuma: o domínio chega ao app pela rede interna. A porta 3000 do servidor é do próprio Easypanel (publicar a do app dá "port is already allocated").

### Passo 5. Primeiro deploy

Clique em **Implantar** e acompanhe o log. O build leva de 2 a 4 minutos. No fim, `https://<domínio>/api/saude` responde (sem senha) e o site pede a senha da homologação.

Se o log terminar em `container ...-app-1 is unhealthy` e `docker logs <container-do-app>` mostrar `password authentication failed`, o banco foi criado antes da `BANCO_SENHA` (aconteceu na primeira subida, 11/12/2026). Com o banco ainda **vazio**, apague o volume e implante de novo (com dados, não: troque a senha dentro do banco):

```bash
docker rm -f <projeto>-app-1 <projeto>-backup-1 <projeto>-banco-1
docker volume rm <projeto>_banco
```

### Passo 6. Trazer os dados do computador

1. No computador, gere um backup conferido (`docker compose run --rm --no-deps backup agora`) e envie os três arquivos dele para o servidor (o `<data>` aparece no log, ex.: `20261211-155629`):

```bash
scp backups/banco-<data>.dump backups/dados-<data>.tar.gz backups/backup-<data>.sha256 root@<ip-do-servidor>:/opt/shopbike/backups/
```

2. No servidor, por SSH, ache os containers do serviço:

```bash
docker ps --format "{{.Names}}" | grep -E "app|backup"
```

3. Pare o app, restaure e suba o app de novo (troque os nomes pelos da lista acima):

```bash
docker stop <container-do-app>
```

```bash
docker exec -e CONFIRMAR=sim <container-do-backup> sh /scripts/backup.sh restaurar <data>
```

```bash
docker start <container-do-app>
```

4. Confira `/api/saude` e entre no painel com o seu usuário de sempre.
5. No painel, **Busca** → **Reconstruir índice** (o índice não vai no backup).

### Passo 7. Ligar o deploy automático

1. No serviço `loja`, aba **Implantações**: copie a URL do **Deployment Trigger** (é um segredo: quem tem a URL dispara deploy; se vazar, clique em renovar o token).
2. No GitHub: repositório → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
   - **Name:** `EASYPANEL_DEPLOY_URL`;
   - **Secret:** a URL copiada.
3. Pronto. No próximo envio para a `main`, a aba **Actions** do GitHub mostra "Implantar no Easypanel" depois dos testes, e o Easypanel mostra o deploy novo.

Sem o segredo, o passo só avisa "nada foi implantado". **Não** ligue também o "Auto Deploy" do Easypanel (se aparecer): ele implantaria antes dos testes.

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
