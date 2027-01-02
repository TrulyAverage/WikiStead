# WikiStead for running in public. compose.yaml starts it together with a proxy and a database.
FROM node:22-slim AS manifests
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/document/package.json packages/document/
COPY packages/editor/package.json packages/editor/
COPY packages/markup/package.json packages/markup/
COPY packages/elements/package.json packages/elements/
COPY packages/render/package.json packages/render/
COPY packages/theme/package.json packages/theme/

FROM manifests AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# Only what is needed for running. Node reads the packages of the workspace directly from their source.
FROM manifests AS running
RUN pnpm install --frozen-lockfile --prod --filter "@wikistead/web..." && rm -rf packages/editor
COPY packages/core/src packages/core/src
COPY packages/core/scripts packages/core/scripts
COPY packages/db/src packages/db/src
COPY packages/db/migrations packages/db/migrations
COPY packages/document/src packages/document/src
COPY packages/markup/src packages/markup/src
COPY packages/elements/src packages/elements/src
COPY packages/render/src packages/render/src
COPY packages/theme/src packages/theme/src
COPY apps/web/server.js apps/web/
COPY --from=build /app/apps/web/build apps/web/build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=running /app .
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
