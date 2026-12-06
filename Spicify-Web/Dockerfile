FROM node:22-bookworm-slim AS dependencies
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:22-bookworm-slim
WORKDIR /app/server
ENV NODE_ENV=production SPICIFY_PUBLIC=1 AUTO_SCAN=false
ENV SPICIFY_PUBLIC_MUSIC=/app/public-music SPICIFY_PUBLIC_DATA=/app/public-data
COPY --from=dependencies /app/server/node_modules ./node_modules
COPY server/package.json ./package.json
COPY server/src ./src
COPY dist /app/dist
COPY public-music /app/public-music
RUN mkdir /app/public-data && chown node:node /app/public-data
USER node
HEALTHCHECK --interval=30s --timeout=6s --start-period=20s CMD ["node","-e","fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health',{signal:AbortSignal.timeout(4500)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "src/server.js"]
