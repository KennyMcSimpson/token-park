FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.4.1 --activate
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
RUN pnpm install --frozen-lockfile && pnpm build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data
ENV WEB_DIST=/app/web
COPY --from=builder /app/apps/server/dist/bundle.cjs ./server.cjs
COPY --from=builder /app/apps/web/dist ./web
EXPOSE 3000
CMD ["node", "--no-warnings", "server.cjs"]
