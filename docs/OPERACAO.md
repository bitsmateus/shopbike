# Operação: backup, restauração, erros e monitoramento

Rotina da ShopBike no ar. Vale para o computador local e para o servidor (mesmo `docker-compose.yml`).

## Backup

O serviço `backup` do `docker-compose.yml` faz, todo dia às `BACKUP_HORA` (padrão **03:00**, horário de Brasília):

1. Cópia do banco (`banco-AAAAMMDD-HHMMSS.dump`, formato do `pg_dump`).
2. Cópia dos arquivos da vitrine e das fotos do catálogo (`dados-AAAAMMDD-HHMMSS.tar.gz`; as fotos ficam em `midia/` dentro dela).
3. Impressão digital dos dois (`backup-….sha256`), para detectar arquivo corrompido.
4. **Conferência:** restaura o banco num banco temporário e compara tabelas e migrações com o banco no momento do backup. Backup que não restaura não vale.
5. Guarda `BACKUP_DIAS` dias (padrão **14**) e apaga os mais antigos.

O resultado fica em `ultimo.json` e aparece em **Configurações › Sistema** e no `/api/saude`. Ao subir, o serviço faz um backup na hora se o último tiver mais de 26 h ou não tiver passado na conferência.

Os arquivos ficam na pasta `BACKUP_PASTA` (padrão `./backups`, fora do Git).

### Comandos

| Para | Comando |
|---|---|
| Fazer um backup agora | `docker compose exec backup sh /scripts/backup.sh agora` |
| Ver os backups guardados | `docker compose exec backup sh /scripts/backup.sh listar` |
| Conferir o último (ou um arquivo) | `docker compose exec backup sh /scripts/backup.sh conferir` |
| Ver o log do backup | `docker compose logs backup` |

### Restaurar (voltar no tempo)

Apaga o banco e os arquivos atuais e volta para o backup escolhido.

```bash
docker compose stop app
```

```bash
docker compose run --rm --no-deps -e CONFIRMAR=sim backup restaurar 20261207-030000
```

```bash
docker compose start app
```

Sem `CONFIRMAR=sim`, o comando só explica o que vai fazer e não mexe em nada. Se a impressão digital (`.sha256`) não conferir, ele se recusa a restaurar.

## Mudança para o servidor novo

Testado em 07/12/2026: um segundo sistema vazio, restaurado a partir do backup, ficou idêntico ao original (usuários, perfis, auditoria, sessões e vitrine byte a byte).

1. No servidor novo: Docker, o projeto (`git clone`) e o **mesmo `.env`**. A `TOTP_CHAVE` tem de ser a mesma, senão ninguém passa do código do Google Authenticator.
2. Copie a pasta de backups do servidor antigo (ou do computador) para a `BACKUP_PASTA` do novo.
3. Suba só o banco:

```bash
docker compose up -d banco
```

4. Restaure o backup mais recente:

```bash
docker compose run --rm --no-deps -e CONFIRMAR=sim backup restaurar <data>
```

5. Suba tudo:

```bash
docker compose up -d --build
```

6. Confira `/api/saude` e entre no painel. Troque o DNS só depois disso.

## Cópia fora do servidor

Um backup guardado só no próprio servidor não protege contra perda do disco ou da máquina. Por isso, depois de cada backup **conferido**, o serviço `backup` manda os três arquivos (`banco-`, `dados-` e `backup-<data>.sha256`) para um **bucket privado do Cloudflare R2** (decisão de 10/12/2026), confere lá o tamanho e o hash de cada um e apaga o que tiver mais de `BACKUP_R2_DIAS` (padrão **30**). Backup que não passou na conferência não sobe.

**Como ligar (uma vez):**
1. No painel da Cloudflare: **R2 › Create bucket** (ex.: `shopbike-backups`, sem acesso público).
2. **R2 › Manage API tokens › Create API token**, permissão **Object Read & Write** só para esse bucket. Guarde o *Access Key ID* e o *Secret Access Key* (aparecem uma vez).
3. No `.env` do servidor (ou nas variáveis do Easypanel): `BACKUP_R2_CONTA` (ID da conta, na página do R2), `BACKUP_R2_BUCKET`, `BACKUP_R2_CHAVE_ID` e `BACKUP_R2_CHAVE_SECRETA`. As chaves são segredo: nunca no Git.
4. `docker compose up -d --build backup` e `docker compose exec backup sh /scripts/backup.sh agora`. Em **Configurações › Sistema**, "Cópia fora do servidor (R2)" deve dizer "enviada e conferida".

Se o envio falhar (chave errada, R2 fora do ar), o backup local continua valendo, o log registra `backup.fora_falhou` com o motivo e a saúde (`/api/saude`) passa a alertar. Na produção, a saúde também alerta se a cópia estiver desligada. Corrigido o problema, `enviar` reenvia o último e limpa o alerta.

| Para | Comando |
|---|---|
| Reenviar o último (ou um) backup ao R2 | `docker compose exec backup sh /scripts/backup.sh enviar [data]` |
| Ver o que está guardado no R2 | `docker compose exec backup sh /scripts/backup.sh remotos` |
| Trazer um backup do R2 (servidor novo, disco perdido) | `docker compose run --rm --no-deps backup baixar <data>` e depois o "Restaurar" acima |

Testado em 10/12/2026 com um armazenamento S3 local (MinIO) no lugar do R2: envio e conferência; `baixar` numa pasta vazia, com o sha256 conferindo e a restauração de teste passando (68 tabelas, 10.573 linhas, 29 migrações); chave errada registrou a falha sem mostrar a chave e a saúde alertou; `enviar` limpou o alerta; `BACKUP_R2_DIAS=0` não apaga o que acabou de subir (vale 30).

## Erros do sistema

Todo erro do servidor (tela, rota, ação, proxy) vai para o log e para **Configurações › Sistema**, agrupado: o mesmo erro no mesmo lugar vira uma linha com o número de vezes. E-mails, números longos (CPF, cartão, telefone) e tokens são apagados antes de gravar. "Marcar como resolvido" fica na auditoria; se o erro acontecer de novo, volta a aparecer.

Logs do Docker: `docker compose logs -f app` (JSON, uma linha por evento). Cada serviço guarda no máximo 5 arquivos de 10 MB.

## Monitor externo e alertas

O `/api/saude` responde sem senha:

- **status 200** = site no ar; **503** = banco, chave do autenticador ou pasta de dados com problema.
- **`"alertas": []`** = nada pendente. Quando há algo, a lista diz o quê: backup atrasado ou não conferido, erros do sistema na última hora.

**Pendente (servidor novo):** um monitor **fora do servidor da loja** (Uptime Kuma noutra máquina, ou UptimeRobot/Better Stack) com dois avisos:

1. *HTTP* em `https://<domínio>/api/saude`, a cada 1 minuto, alerta se não for 200.
2. *Palavra-chave* em `https://<domínio>/api/saude` procurando `"alertas":[]`, a cada 15 minutos, alerta se não achar.

Os avisos vão para o WhatsApp da NX (webhook do monitor → API da NX). **[A CONFIRMAR]** número do grupo e formato da API de envio da NX.
