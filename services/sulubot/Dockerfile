# SuluBot: one image, three programs (api, bot, jobs). Built from the repository's root:  docker build -f services/sulubot/Dockerfile .
FROM node:22-slim AS build
WORKDIR /bot
ENV CI=true
RUN npm install -g pnpm@10.28.0
COPY services/sulubot/package.json services/sulubot/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY services/sulubot/ ./
# the client is generated without Prisma's schema engine: SuluBot runs its own migrations (src/database/migrate.ts)
RUN PRISMA_SCHEMA_ENGINE_BINARY=/bin/true pnpm build && pnpm prune --prod --ignore-scripts

FROM node:22-slim
WORKDIR /bot
ENV NODE_ENV=production SULUBOT_HOST=0.0.0.0
COPY --from=build /bot/node_modules node_modules
COPY --from=build /bot/dist dist
COPY --from=build /bot/prisma/migrations prisma/migrations
COPY --from=build /bot/package.json package.json
USER node
EXPOSE 8788
CMD ["node", "dist/apps/api.js"]
