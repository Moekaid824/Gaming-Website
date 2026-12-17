FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/cache ./cache
COPY --from=build /app/cachewide ./cachewide
COPY package.json avatars.json snapshot.json release-dates.json accounts.mjs alerts.mjs artwork.mjs consoles.mjs deals.mjs providers.mjs server.mjs steam.mjs ./
RUN mkdir /app/data && chown node:node /app/data
ENV HOST=0.0.0.0 NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
HEALTHCHECK --start-period=30s --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.mjs"]
