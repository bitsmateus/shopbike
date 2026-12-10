# Imagem do serviço "backup": PostgreSQL 16 (pg_dump/pg_restore da mesma versão do banco) + rclone,
# que manda a cópia para fora do servidor (Cloudflare R2). Ver scripts/backup/backup.sh.
FROM postgres:16-alpine
RUN apk add --no-cache rclone
COPY backup.sh /scripts/backup.sh
ENTRYPOINT ["sh", "/scripts/backup.sh"]
CMD ["rodar"]
