ARG NODE_VERSION=26.12.1

# 网页（Vue）在构建机自己的架构上打包一次，产物与架构无关；构建工具不进运行镜像。
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-bookworm-slim AS web
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./web/
RUN npm run build

FROM node:${NODE_VERSION}-bookworm-slim

ARG APP_VERSION=dev
ARG VCS_REF=unknown
LABEL org.opencontainers.image.title="azurekiln-tripwise-server" \
      org.opencontainers.image.description="行程有谱 tripwise 服务端与 Web 前端" \
      org.opencontainers.image.source="https://github.com/azurekiln2333/azurekiln-tripwise-server" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}"

WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=17652 \
    DATA_DIR=/app/data \
    APP_VERSION=${APP_VERSION}

# 运行时依赖（pg、mysql2）按 package-lock.json 精确安装，不带上开发依赖。
# 先复制清单再安装，源码改动不会让这一层缓存失效。
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY src/ ./src/
COPY --from=web /build/web/dist/ ./web/dist/
# src/catalog.js 与 src/routes/trips.js 直接读取这两个文件，必须随镜像发布。
COPY web/assets/destinations.js web/assets/planning.js ./web/assets/
# C2 提供 grant-admin.js；白名单中的 ci-backend.sh 保证 C2 合并前目录非空。
COPY scripts/ ./scripts/
COPY --chmod=0755 docker-entrypoint.sh ./docker-entrypoint.sh
RUN command -v setpriv

EXPOSE 17652
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||17652)+'/api/health',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "src/server.js"]
