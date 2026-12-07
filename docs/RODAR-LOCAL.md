# Rodar a ShopBike no seu computador

Enquanto o servidor novo da ShopBike não chega, cada passo do roteiro é conferido aqui: a **mesma imagem** que vai para o servidor, com o banco PostgreSQL, rodando no seu computador.

## Uma vez só: instalar

1. **Docker Desktop** (docker.com → Docker Desktop para Windows). Na instalação, deixe marcado "Use WSL 2". Reinicie o Windows se ele pedir e abra o Docker Desktop até aparecer "Engine running".
2. **Git** (git-scm.com), com as opções padrão.
3. No PowerShell, baixe o projeto:

```bash
cd $HOME\Documents
```

```bash
git clone -b claude/dreamy-cannon-07i47i https://github.com/bitsmateus/shopbike.git
```

## Subir

Com o Docker Desktop aberto, no PowerShell:

```bash
cd $HOME\Documents\shopbike
```

```bash
docker compose up -d --build
```

A primeira vez leva alguns minutos (baixa as imagens e monta o sistema).

**Acesso ao painel:** antes de subir pela primeira vez, crie um arquivo `.env` na pasta do projeto com o primeiro administrador:

```
ADMIN_EMAIL=seu-email@exemplo.com
ADMIN_SENHA_INICIAL=uma-senha-provisoria
```

No primeiro login o painel pede, nesta ordem:

1. **Configurar o Google Authenticator:** instale o app no celular, toque em "+" e leia o QR Code. Digite o código de 6 dígitos que aparecer.
2. **Guardar os 10 códigos de recuperação:** servem se você perder o celular. Copie, baixe ou imprima.
3. **Trocar a senha inicial** por uma sua, com no mínimo 8 caracteres.

Marque "Lembrar este computador por 30 dias" para não digitar o código toda vez neste computador.

O `.env` também guarda a chave do autenticador (`TOTP_CHAVE`) e o SMTP do "esqueci a senha". Ele não vai para o Git.

Depois abra:

- **Saúde:** http://localhost:3000/api/saude → precisa mostrar `"ok":true` e `"banco":"ok"`
- **Loja:** http://localhost:3000
- **Painel:** http://localhost:3000/admin

## A cada passo novo

Quando eu avisar que um passo está pronto:

```bash
git pull
```

```bash
docker compose up -d --build
```

O banco e os dados da vitrine continuam: só o sistema é atualizado. As mudanças no banco entram sozinhas.

## Outros comandos

| Para | Comando |
|---|---|
| Ver os logs | `docker compose logs -f app` |
| Backup agora / restaurar | ver `docs/OPERACAO.md` (os backups ficam na pasta `backups`) |
| Parar (os dados ficam) | `docker compose down` |
| Apagar tudo e começar do zero | `docker compose down -v` |
| Perdi o celular e os códigos (local) | `docker compose exec banco psql -U shopbike -d shopbike -c "update usuario set totp_ativo=false, totp_segredo=null"`: o próximo login mostra o QR Code de novo |
| Esqueci a senha do painel (local) | `docker compose exec banco psql -U shopbike -d shopbike -c "truncate usuario cascade"` e depois `docker compose restart app`: o administrador do `.env` é criado de novo |
| Usar outra porta | crie um arquivo `.env` com `PORTA=3001` |

## Se der errado

| Sintoma | O que fazer |
|---|---|
| `docker` não reconhecido ou "cannot connect" | Abra o Docker Desktop e espere "Engine running" |
| Porta 3000 ocupada | Arquivo `.env` com `PORTA=3001` e abra http://localhost:3001 |
| Página não abre logo depois de subir | Espere uns segundos: o sistema espera o banco ficar pronto |
| Qualquer outra coisa | Rode `docker compose logs app` e me mande o final |

## Para programar (opcional)

Sem montar a imagem a cada mudança: `npm install`, `npm run db:local` (só o banco) e `npm run dev`, com `DATABASE_URL=postgres://shopbike:shopbike@localhost:5432/shopbike` no `.env`.
