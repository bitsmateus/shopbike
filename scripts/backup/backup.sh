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
#
# Variáveis: PGHOST PGUSER PGPASSWORD PGDATABASE (conexão), BACKUP_HORA, BACKUP_DIAS (padrão 14).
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
  segundos=$(( $(date +%s) - inicio ))

  cat > "$PASTA/ultimo.json.tmp" <<JSON
{"quando":"$(date -u +%Y-%m-%dT%H:%M:%SZ)","backup":"$ts","banco":"banco-$ts.dump","tamanhoBanco":$(stat -c %s "$banco"),"dados":"dados-$ts.tar.gz","tamanhoDados":$(stat -c %s "$dados"),"conferido":$conferido,"tabelas":$tabelas,"linhas":$linhas,"migracoes":$mig,"segundos":$segundos,"erro":$erro}
JSON
  mv "$PASTA/ultimo.json.tmp" "$PASTA/ultimo.json"

  # guarda BACKUP_DIAS dias (o backup de agora nunca é apagado)
  find "$PASTA" -maxdepth 1 \( -name 'banco-*.dump' -o -name 'dados-*.tar.gz' -o -name 'backup-*.sha256' \) -mtime +"$DIAS" -exec rm -f {} \;

  if [ "$conferido" = true ]; then
    log info backup.concluido "\"backup\":\"$ts\",\"conferido\":true,\"tabelas\":$tabelas,\"linhas\":$linhas,\"segundos\":$segundos"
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
  *) echo "Comandos: rodar | agora | conferir [arquivo] | listar | restaurar <data>"; exit 1 ;;
esac
