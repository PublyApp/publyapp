# syntax=docker/dockerfile:1

FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS prune

WORKDIR /workspace

RUN corepack enable && corepack prepare pnpm@10.13.1 --activate

COPY . .
# Use pnpm dlx here because turbo prune runs before workspace deps are installed.
# It is pinned to turbo@2.9.12 to keep this bootstrapping step reproducible.
RUN pnpm dlx turbo@2.9.12 prune front --docker

FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS install

WORKDIR /workspace

RUN corepack enable && corepack prepare pnpm@10.13.1 --activate

COPY --from=prune /workspace/out/json/ ./

RUN pnpm install --frozen-lockfile --ignore-scripts

# `turbo prune --docker` only copies workspace packages reachable through
# declared `dependencies`. `packages/_tsconfig` has no such declared
# dependents (apps/front, packages/shared-ts, and packages/client-ts each
# reference it only via the `extends` chain of their tsconfig.json), so
# turbo drops it from `out/full/packages/`. The @tanstack/router-plugin
# still resolves `apps/front/tsconfig.json`'s `extends:
# ../../packages/_tsconfig/tsconfig.base.json` at vite build time, and the
# tsconfig path lands on a missing file inside the container, aborting
# `pnpm --filter front build`. Pull the `_tsconfig` tree in explicitly so
# every tsconfig `extends` chain resolves the same way it does at the repo
# root. Local `pnpm install` already materializes any `.d.ts` paths
# underneath it via workspaces; this is a pure file-system copy.
COPY packages/_tsconfig ./packages/_tsconfig

FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS build

WORKDIR /workspace

RUN corepack enable && corepack prepare pnpm@10.13.1 --activate

COPY --from=install /workspace/ ./
COPY --from=prune /workspace/out/full/ ./

# Vite inlines VITE_* vars at build time, so this must be set before the
# build step. Defaults to false so a production build with no build arg
# keeps the /field-validation demo route gated off; the e2e test image
# turns it on via docker-compose.test.yml to cover the zod locale's localized
# built-in validation messages.
ARG VITE_FEATURE_FIELD_VALIDATION_DEMO_ENABLED=false
ENV VITE_FEATURE_FIELD_VALIDATION_DEMO_ENABLED=$VITE_FEATURE_FIELD_VALIDATION_DEMO_ENABLED

RUN node apps/front/scripts/guards/assert-pinned.ts
RUN pnpm --filter @org/shared-ts run postinstall
RUN pnpm --filter front build
# `deploy` is the pnpm workspace deploy subcommand, not a package script.
#
# The root `prepare` script (packages/scripts-ts/src/install-git-hooks.ts,
# issue #1852) wires git hooks for developer checkouts and fails LOUD when it
# cannot — the exact behaviour the repo wants for humans. Containers are the
# opposite: no .git, and packages/scripts-ts is not part of front's pruned
# tree (turbo prune front copies only front's dependency closure), so prepare
# must never run inside this image. pnpm deploy runs the root lifecycle, so
# strip `scripts.prepare` from the pruned root manifest first — the deploy
# design documented in docs/records/2026-07-29-spec-deployment-guide.md.
RUN node -e "const fs=require('fs'),m=JSON.parse(fs.readFileSync('package.json','utf8'));delete m.scripts.prepare;fs.writeFileSync('package.json',JSON.stringify(m))"
RUN pnpm --filter=front deploy --legacy --prod /workspace/deploy
# `--prod` installs the production *install* closure, which is ~196 MB larger
# than the production *runtime* closure: the TanStack Start plugin drags
# vite/rolldown/esbuild/lightningcss in as peers, `typescript` arrives as an
# optional peer of i18next, and `posthog-js` is browser-only. The prune step
# keeps only the packages `server.ts`, `server-shutdown.ts`, `trust-proxy.ts`
# and the built `dist/server` chunks import (plus their dependencies), and
# drops the ~3 MB of source maps Vite emits. See scripts/ci/prune-runtime-deps.ts.
RUN node apps/front/scripts/ci/prune-runtime-deps.ts /workspace/deploy

FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS runtime
# The runtime only runs `node server.ts`; the npm/corepack/yarn toolchain
# bundled with the base image is dead weight and its transitive deps (tar,
# undici, brace-expansion) are the image's remaining fixable CVEs.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
  /opt/yarn* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
  /usr/local/bin/yarn /usr/local/bin/yarnpkg
# The pinned node digest predates the current Alpine security updates: upgrade
# the base packages so the HIGH gate (busybox, openssl) stays green.
RUN apk upgrade --no-cache
LABEL org.opencontainers.image.source="https://github.com/PublyApp/publyapp"
LABEL org.opencontainers.image.description="PublyApp front web"

RUN addgroup -S app && adduser -S -G app app

WORKDIR /app
COPY --from=build /workspace/deploy/node_modules ./node_modules
COPY --from=build /workspace/deploy/package.json /app/package.json
COPY --from=build /workspace/deploy/server.ts /app/server.ts
COPY --from=build /workspace/deploy/server-shutdown.ts /app/server-shutdown.ts
COPY --from=build /workspace/deploy/trust-proxy.ts /app/trust-proxy.ts
COPY --from=build /workspace/deploy/dist ./dist

ENV PORT=5050
ENV NODE_ENV=production
# Default to loopback-only so the image boots safely without a reverse proxy.
# Production deployments MUST override this with the proxy peer's /32 address.
ENV TRUSTED_PROXY_CIDRS="127.0.0.1/32,::1/128"
EXPOSE 5050
HEALTHCHECK --interval=5s --timeout=3s --start-period=15s --retries=20 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5050)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

USER app
CMD ["node", "server.ts"]
