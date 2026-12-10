#!/bin/sh
# Backup da ShopBike: banco (pg_dump) + arquivos da vitrine (/dados), com conferência.
# Roda no serviço "backup" do docker-compose.yml (imagem postgres:16-alpine).
#
#   rodar              fica de pé e faz o backup todo dia às BACKUP_HORA (padrão 03:00)
#   agora              faz um backup agora
#   conferir [arq]     restaura um backup num banco temporário e confere (padrão: o último)
#   listar             mostra os backups guardados
#   restaurar <data>   volta o banco e os arquivos para o backup <data> (ex.: 20261207-030000)
#                      exige CONFIRMAR=sim; pare o app antes (docker compose stop app)
#   enviar [data]      manda o backup <data> (padrão: o último) para fora do servidor (R2)
#   remotos            lista os backups guardados no R2
#   baixar <data>      traz do R2 para a pasta local (servidor novo ou disco perdido); depois: restaurar <data>
#
# Variáveis: PGHOST PGUSER PGPASSWORD PGDATABASE (conexão), BACKUP_HORA, BACKUP_DIAS (padrão 14).
# Cópia fora do servidor (decisão de 10/12/2026: bucket privado do Cloudflare R2), ligada com
# BACKUP_R2_BUCKET + BACKUP_R2_CHAVE_ID + BACKUP_R2_CHAVE_SECRETA + BACKUP_R2_CONTA (ou BACKUP_R2_ENDPOINT).
# BACKUP_R2_DIAS (padrão 30) = quantos dias guardar lá. Só vai backup que passou na conferência.
set -eu

PASTA=/backups
DADOS=/dados
HORA="${BACKUP_HORA:-03:00}"
DIAS="${BACKUP_DIAS:-14}"
TEMP_DB="shopbike_conferencia"
# sem os avisos do PostgreSQL ("NOTICE: ... skipping") no log
export PGOPTIONS="-c client_min_messages=warning"

log() { printf '{"nivel":"%s","evento":"%s","quando":"%s"%s}\n' "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${3:+,$3}"; }

esperar_banco() {
  i=0
  until pg_isready -q; do
    i=$((i + 1)); [ "$i" -ge 60 ] && { log erro backup.banco_fora; exit 1; }
    sleep 2
  done
}

# lista "tabela linhas" do banco indicado
contagens() {
  psql -d "$1" -Atc "select tablename from pg_tables where schemaname = 'public' order by 1" | while read -r t; do
    printf '%s %s\n' "$t" "$(psql -d "$1" -Atc "select count(*) from \"$t\"")"
  done
}

migracoes() { psql -d "$1" -Atc "select count(*) from drizzle.__drizzle_migrations" 2>/dev/null || echo 0; }

# ---------------------------------------------------------------- cópia fora do servidor (rclone + R2)

R2_DIAS="${BACKUP_R2_DIAS:-30}"
# número inteiro de 1 em diante (0 apagaria lá até o backup que acabou de subir)
case "$R2_DIAS" in ''|*[!0-9]*|0) R2_DIAS=30 ;; esac
R2_PREFIXO="shopbike"
fora_ligada() { [ -n "${BACKUP_R2_BUCKET:-}" ] && [ -n "${BACKUP_R2_CHAVE_ID:-}" ] && [ -n "${BACKUP_R2_CHAVE_SECRETA:-}" ] && { [ -n "${BACKUP_R2_CONTA:-}" ] || [ -n "${BACKUP_R2_ENDPOINT:-}" ]; }; }

# rclone sem arquivo de configuração: o remoto "fora" vem das variáveis (as chaves não vão para o log)
preparar_rclone() {
  command -v rclone >/dev/null || { echo "rclone não está na imagem (use a imagem do serviço backup)"; return 1; }
  export RCLONE_CONFIG_FORA_TYPE=s3
  export RCLONE_CONFIG_FORA_PROVIDER="${BACKUP_R2_PROVEDOR:-Cloudflare}"
  export RCLONE_CONFIG_FORA_ACCESS_KEY_ID="$BACKUP_R2_CHAVE_ID"
  export RCLONE_CONFIG_FORA_SECRET_ACCESS_KEY="$BACKUP_R2_CHAVE_SECRETA"
  export RCLONE_CONFIG_FORA_ENDPOINT="${BACKUP_R2_ENDPOINT:-https://${BACKUP_R2_CONTA:-}.r2.cloudflarestorage.com}"
  export RCLONE_CONFIG_FORA_REGION=auto
  export RCLONE_CONFIG_FORA_NO_CHECK_BUCKET=true
  export RCLONE_CONFIG_FORA_ACL=private
}
DESTINO() { echo "fora:$BACKUP_R2_BUCKET/$R2_PREFIXO"; }

# manda os 3 arquivos do backup $1 e confere o tamanho e o hash lá; imprime "ok" ou "falhou motivo"
enviar_fora() {
  ts="$1"
  preparar_rclone >/tmp/rclone.err 2>&1 || { echo "falhou $(head -c 200 /tmp/rclone.err | tr '\n"' '  ')"; return; }
  for arq in "banco-$ts.dump" "dados-$ts.tar.gz" "backup-$ts.sha256"; do
    if ! rclone copyto --s3-upload-concurrency 2 --retries 3 --low-level-retries 5 "$PASTA/$arq" "$(DESTINO)/$arq" >/tmp/rclone.err 2>&1; then
      echo "falhou envio de $arq: $(tail -c 200 /tmp/rclone.err | tr '\n"' '  ')"; return
    fi
  done
  # conferência: o que está lá tem o mesmo tamanho e o mesmo hash (md5) do daqui
  if ! rclone check --one-way --include "*-$ts.*" "$PASTA" "$(DESTINO)" >/tmp/rclone.err 2>&1; then
    echo "falhou conferência no R2: $(tail -c 200 /tmp/rclone.err | tr '\n"' '  ')"; return
  fi
  # guarda R2_DIAS dias lá (o de agora nunca é apagado)
  rclone delete --min-age "${R2_DIAS}d" "$(DESTINO)" >/dev/null 2>&1 || true
  echo ok
}

# restaura o arquivo num banco temporário e compara com o banco no momento do backup
# ($2 = tabelas, $3 = migrações contadas antes do pg_dump; sem eles, compara com o banco agora)
# imprime "ok tabelas linhas migracoes" ou "falhou motivo"
conferir_arquivo() {
  arq="$1"
  psql -d postgres -qc "drop database if exists $TEMP_DB" >/dev/null
  psql -d postgres -qc "create database $TEMP_DB" >/dev/null
  if ! pg_restore --no-owner --exit-on-error -d "$TEMP_DB" "$arq" 2>/tmp/restauracao.err; then
    psql -d postgres -qc "drop database if exists $TEMP_DB" >/dev/null
    echo "falhou pg_restore: $(head -c 200 /tmp/restauracao.err | tr '\n"' '  ')"
    return
  fi
  tab_origem="${2:-$(psql -d "$PGDATABASE" -Atc "select count(*) from pg_tables where schemaname = 'public'")}"
  tab_copia=$(psql -d "$TEMP_DB" -Atc "select count(*) from pg_tables where schemaname = 'public'")
  mig_origem="${3:-$(migracoes "$PGDATABASE")}"
  mig_copia=$(migracoes "$TEMP_DB")
  linhas=$(contagens "$TEMP_DB" | awk '{ s += $2 } END { print s + 0 }')
  psql -d postgres -qc "drop database if exists $TEMP_DB" >/dev/null
  if [ "$tab_origem" != "$tab_copia" ] || [ "$mig_origem" != "$mig_copia" ]; then
    echo "falhou tabelas $tab_copia de $tab_origem, migracoes $mig_copia de $mig_origem"
  else
    echo "ok $tab_copia $linhas $mig_copia"
  fi
}

fazer_backup() {
  esperar_banco
  ts=$(date +%Y%m%d-%H%M%S)
  inicio=$(date +%s)
  banco="$PASTA/banco-$ts.dump"
  dados="$PASTA/dados-$ts.tar.gz"
  log info backup.inicio "\"backup\":\"$ts\""

  # como o banco estava no momento do backup (para a conferência não depender do que mudou depois)
  tab_antes=$(psql -Atc "select count(*) from pg_tables where schemaname = 'public'")
  mig_antes=$(migracoes "$PGDATABASE")
  pg_dump -Fc -f "$banco.parcial" && mv "$banco.parcial" "$banco"
  tar -czf "$dados.parcial" -C "$DADOS" . && mv "$dados.parcial" "$dados"
  (cd "$PASTA" && sha256sum "banco-$ts.dump" "dados-$ts.tar.gz" > "backup-$ts.sha256")

  resultado=$(conferir_arquivo "$banco" "$tab_antes" "$mig_antes")
  conferido=false; tabelas=0; linhas=0; mig=0; erro=null
  case "$resultado" in
    ok*) set -- $resultado; conferido=true; tabelas=$2; linhas=$3; mig=$4 ;;
    *) erro="\"$resultado\"" ;;
  esac
  # cópia fora do servidor: só de backup conferido
  fora_ligado=false; fora_enviado=false; fora_erro=null
  if fora_ligada; then
    fora_ligado=true
    if [ "$conferido" = true ]; then
      envio=$(enviar_fora "$ts")
      if [ "$envio" = ok ]; then fora_enviado=true; else fora_erro="\"$envio\""; fi
    else
      fora_erro='"backup não conferido: não enviado"'
    fi
  fi
  segundos=$(( $(date +%s) - inicio ))

  cat > "$PASTA/ultimo.json.tmp" <<JSON
{"quando":"$(date -u +%Y-%m-%dT%H:%M:%SZ)","backup":"$ts","banco":"banco-$ts.dump","tamanhoBanco":$(stat -c %s "$banco"),"dados":"dados-$ts.tar.gz","tamanhoDados":$(stat -c %s "$dados"),"conferido":$conferido,"tabelas":$tabelas,"linhas":$linhas,"migracoes":$mig,"segundos":$segundos,"erro":$erro,"fora":{"ligado":$fora_ligado,"enviado":$fora_enviado,"diasGuardados":$R2_DIAS,"erro":$fora_erro}}
JSON
  mv "$PASTA/ultimo.json.tmp" "$PASTA/ultimo.json"

  # guarda BACKUP_DIAS dias (o backup de agora nunca é apagado)
  find "$PASTA" -maxdepth 1 \( -name 'banco-*.dump' -o -name 'dados-*.tar.gz' -o -name 'backup-*.sha256' \) -mtime +"$DIAS" -exec rm -f {} \;

  if [ "$conferido" = true ]; then
    log info backup.concluido "\"backup\":\"$ts\",\"conferido\":true,\"tabelas\":$tabelas,\"linhas\":$linhas,\"segundos\":$segundos,\"foraDoServidor\":$fora_enviado"
    if [ "$fora_ligado" = true ] && [ "$fora_enviado" = false ]; then log erro backup.fora_falhou "\"backup\":\"$ts\",\"motivo\":$fora_erro"; fi
  else
    log erro backup.nao_conferido "\"backup\":\"$ts\",\"motivo\":$erro"
    return 1
  fi
}

ultimo_tem_mais_de_26h() {
  [ ! -f "$PASTA/ultimo.json" ] && return 0
  [ -n "$(find "$PASTA/ultimo.json" -mmin +1560)" ]
}

rodar() {
  log info backup.servico_no_ar "\"hora\":\"$HORA\",\"dias\":$DIAS"
  # ao subir: refaz se o último for velho ou não tiver passado na conferência
  if ultimo_tem_mais_de_26h || grep -q '"conferido":false' "$PASTA/ultimo.json"; then fazer_backup || true; fi
  feito_em=""
  while true; do
    if [ "$(date +%H:%M)" = "$HORA" ] && [ "$(date +%F)" != "$feito_em" ]; then
      fazer_backup || true
      feito_em=$(date +%F)
    fi
    sleep 20
  done
}

restaurar() {
  ts="${1:-}"
  [ -z "$ts" ] && { echo "Use: restaurar <data> (veja: listar)"; exit 1; }
  banco="$PASTA/banco-$ts.dump"; dados="$PASTA/dados-$ts.tar.gz"
  [ -f "$banco" ] || { echo "Não achei $banco"; exit 1; }
  [ "${CONFIRMAR:-}" = "sim" ] || { echo "Isso apaga o banco e os arquivos atuais e volta para $ts. Rode de novo com CONFIRMAR=sim."; exit 1; }
  esperar_banco
  (cd "$PASTA" && [ -f "backup-$ts.sha256" ] && sha256sum -c "backup-$ts.sha256") || { echo "Arquivo corrompido (sha256 não confere)"; exit 1; }
  log info backup.restaurando "\"backup\":\"$ts\""
  psql -qc "drop schema if exists drizzle cascade; drop schema if exists public cascade; create schema public;"
  pg_restore --no-owner --exit-on-error -d "$PGDATABASE" "$banco"
  if [ -f "$dados" ]; then
    find "$DADOS" -mindepth 1 -delete
    tar -xzf "$dados" -C "$DADOS"
  fi
  log info backup.restaurado "\"backup\":\"$ts\",\"migracoes\":$(migracoes "$PGDATABASE")"
}

mkdir -p "$PASTA"
case "${1:-rodar}" in
  rodar) rodar ;;
  agora) fazer_backup ;;
  conferir) esperar_banco; arq="${2:-$(ls -1t "$PASTA"/banco-*.dump 2>/dev/null | head -n 1)}"; [ -n "$arq" ] || { echo "Nenhum backup"; exit 1; }; echo "$(basename "$arq"): $(conferir_arquivo "$arq")" ;;
  listar) ls -lh "$PASTA" | grep -E 'banco-|dados-' || echo "Nenhum backup ainda" ;;
  restaurar) restaurar "${2:-}" ;;
  enviar)
    fora_ligada || { echo "Cópia fora do servidor não configurada (BACKUP_R2_*)"; exit 1; }
    ts="${2:-$(ls -1t "$PASTA"/banco-*.dump 2>/dev/null | head -n 1 | sed 's/.*banco-\(.*\)\.dump/\1/')}"
    [ -n "$ts" ] && [ -f "$PASTA/banco-$ts.dump" ] || { echo "Nenhum backup $ts"; exit 1; }
    r=$(enviar_fora "$ts"); echo "$ts: $r"
    # reenvio do último backup que tinha falhado: a tela Sistema e a saúde deixam de alertar
    if [ "$r" = ok ] && grep -q "\"backup\":\"$ts\"" "$PASTA/ultimo.json" 2>/dev/null; then
      sed "s/\"fora\":{[^}]*}/\"fora\":{\"ligado\":true,\"enviado\":true,\"diasGuardados\":$R2_DIAS,\"erro\":null}/" "$PASTA/ultimo.json" > "$PASTA/ultimo.json.tmp" && mv "$PASTA/ultimo.json.tmp" "$PASTA/ultimo.json"
      log info backup.fora_reenviado "\"backup\":\"$ts\""
    fi
    [ "$r" = ok ] ;;
  remotos)
    fora_ligada || { echo "Cópia fora do servidor não configurada (BACKUP_R2_*)"; exit 1; }
    preparar_rclone && rclone lsl "$(DESTINO)" | sort -k4 ;;
  baixar)
    ts="${2:-}"; [ -n "$ts" ] || { echo "Use: baixar <data> (veja: remotos)"; exit 1; }
    fora_ligada || { echo "Cópia fora do servidor não configurada (BACKUP_R2_*)"; exit 1; }
    preparar_rclone
    rclone copy --include "*-$ts.*" "$(DESTINO)" "$PASTA"
    (cd "$PASTA" && sha256sum -c "backup-$ts.sha256") && echo "Baixado e conferido. Agora: restaurar $ts (com CONFIRMAR=sim)" ;;
  *) echo "Comandos: rodar | agora | conferir [arquivo] | listar | restaurar <data> | enviar [data] | remotos | baixar <data>"; exit 1 ;;
esac
