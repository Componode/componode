# Single-stage build-and-runtime image for Componode.
# The image builds the monorepo from source, then runs the backend which also
# serves the built frontend static assets.

FROM node:26.13.1-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5

RUN apk add --no-cache wget && \
    addgroup -g 10001 componode && \
    adduser -u 10001 -G componode -D componode

RUN npm install -g pnpm@9.15.2

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/agent/package.json packages/agent/
COPY packages/backend/package.json packages/backend/
COPY packages/core/package.json packages/core/
COPY packages/frontend/package.json packages/frontend/
COPY packages/importer-alibaba-cloud/package.json packages/importer-alibaba-cloud/
COPY packages/importer-api-url/package.json packages/importer-api-url/
COPY packages/importer-aws/package.json packages/importer-aws/
COPY packages/importer-azure/package.json packages/importer-azure/
COPY packages/importer-docker/package.json packages/importer-docker/
COPY packages/importer-github/package.json packages/importer-github/
COPY packages/importer-kubernetes/package.json packages/importer-kubernetes/
COPY packages/importer-openshift/package.json packages/importer-openshift/
COPY packages/importer-mcp-server/package.json packages/importer-mcp-server/
COPY packages/importer-sbom-file/package.json packages/importer-sbom-file/
COPY packages/importer-web-url/package.json packages/importer-web-url/

RUN pnpm install --frozen-lockfile

COPY . .

RUN pnpm build

USER componode

ENV NODE_ENV=production

EXPOSE 3000

CMD ["node", "packages/backend/dist/server.js"]
