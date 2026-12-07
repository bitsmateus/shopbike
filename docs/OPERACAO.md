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

**Pendente (servidor novo):** um backup guardado só no próprio servidor não protege contra perda do disco ou da máquina. No servidor, a `BACKUP_PASTA` deve ser copiada todo dia para fora (bucket S3/R2 com `rclone`, ou o backup do provedor). **[A CONFIRMAR]** destino com a ShopBike.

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
