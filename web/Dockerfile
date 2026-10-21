# Web app (shop, account, dashboard, admin). Build from platform/:  docker build -f web/Dockerfile -t commerce-web .
# Configuration is read at runtime (one image for every environment): API_URL, PUBLIC_API_URL, PLATFORM_NAME,
# MEDIA_UPLOAD_ORIGINS, TIME_ZONE — see web/README.md.

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY sdk/package.json sdk/
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci --no-audit --no-fund
COPY sdk/src sdk/src
COPY web web
RUN cd web && npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
# Next's standalone output: only the files the server needs, with its own minimal node_modules.
COPY --from=build --chown=node:node /app/web/.next/standalone ./
COPY --from=build --chown=node:node /app/web/.next/static ./web/.next/static
COPY --from=build --chown=node:node /app/web/public ./web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "web/server.js"]
