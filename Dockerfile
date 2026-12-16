# ShopBike · imagem de produção para o Easypanel (build pelo Git, Dockerfile na raiz).
# Node 22 (Debian slim): sem módulo nativo compilado no projeto.

# Imagem base. O CI passa a mesma imagem oficial por um espelho (o Docker Hub limita downloads do GitHub).
ARG NODE_IMAGE=node:22-bookworm-slim

# ---- dependências ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- build ----
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---- execução ----
FROM ${NODE_IMAGE} AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    VITRINE_DADOS_DIR=/app/data

RUN groupadd --system --gid 1001 shopbike && useradd --system --uid 1001 --gid shopbike shopbike

COPY --from=build --chown=shopbike:shopbike /app/.next/standalone ./
COPY --from=build --chown=shopbike:shopbike /app/.next/static ./.next/static
COPY --from=build --chown=shopbike:shopbike /app/public ./public
# Migrações do banco: aplicadas ao subir o servidor (src/instrumentation.ts)
COPY --from=build --chown=shopbike:shopbike /app/drizzle ./drizzle

# Fotos, documentos do antifraude e o vitrine.json antigo (importado no Passo 13). No Easypanel: volume em /app/data.
RUN mkdir -p /app/data && chown shopbike:shopbike /app/data
VOLUME ["/app/data"]

USER shopbike
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/saude').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
