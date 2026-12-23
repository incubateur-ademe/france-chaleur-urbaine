# syntax=docker/dockerfile:1

# One image for the web server, the clock and the migrations: only the command differs (see infra/docker-compose.yml).
# Built by the CI from the repository root: docker build --file infra/Dockerfile .
FROM node:24-trixie-slim

# gdal-bin (ogr2ogr), tippecanoe and unzip are called by the clock jobs; git by scripts/fetch-publicodes-branch.sh
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates gdal-bin git tippecanoe unzip \
  && rm -rf /var/lib/apt/lists/* \
  && npm install --global pnpm@12 \
  && mkdir /app \
  && chown node:node /app

USER node
WORKDIR /app
ENV HUSKY=0 NEXT_TELEMETRY_DISABLED=1

# Dependencies first: this layer is rebuilt only when the lockfile changes. Lifecycle scripts need the sources, they
# run below with `pnpm rebuild`.
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node vendor ./vendor
RUN --mount=type=cache,id=pnpm-store,target=/home/node/.local/share/pnpm/store,uid=1000,gid=1000 \
  pnpm install --frozen-lockfile --ignore-scripts

# public/ (195 MB) rarely changes: its own layer keeps it out of what each commit uploads and downloads
COPY --chown=node:node public ./public
COPY --chown=node:node --exclude=public . .

# The migrations are not part of the build: they run when the environment starts (infra/docker-compose.yml), or as
# a pre-deployment step for the production (infra/prod/Dockerfile).
# GIT_BRANCH lets a pull request use the publicodes branch of the same name, when there is one.
# The install above skipped every lifecycle script, they run here now that the sources are present: `pnpm rebuild` for
# the build scripts of the allowed dependencies (pnpm-workspace.yaml), then the postinstall of the project, which
# `pnpm rebuild` does not run. That postinstall copies the maplibre-gl worker into public/: without it the map renders
# no vector tile, and nothing else fails. Hence the `test`, which stops the build if the worker is missing.
ARG GIT_BRANCH=""
RUN GITHUB_ACTIONS=true GITHUB_REF_TYPE=branch GITHUB_REF_NAME="$GIT_BRANCH" ./scripts/fetch-publicodes-branch.sh \
  && pnpm rebuild \
  && pnpm run postinstall \
  && test -s public/maplibre/maplibre-gl-worker.mjs \
  && mkdir --parents .next/cache

# NEXT_PUBLIC_* values are inlined in the bundle: the image is built for one environment (see infra/README.md).
# NextAuth takes the same URL: the image knows the address it is served at, whatever the hosting platform provides.
# The default keeps a build without the argument usable: NextAuth fails on every page with an empty NEXTAUTH_URL.
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
# Name of the environment (preprod, pr-<number>-<branch>). It is the SMTP username: the shared Mailpit tags every
# e-mail with it (infra/mailpit.yml). The real variable wins over the MAIL_USER of the tracked .env file.
ARG ENVIRONMENT_NAME=local
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXTAUTH_URL=$NEXT_PUBLIC_SITE_URL MAIL_USER=$ENVIRONMENT_NAME

# The build reads no data: DATABASE_URL only has to be defined. The cache mount keeps .next/cache between two builds
# on the same builder, which halves the build time, and keeps it out of the image.
RUN --mount=type=cache,id=next-cache,target=/app/.next/cache,uid=1000,gid=1000 \
  DATABASE_URL=postgres://build:build@localhost:5432/build pnpm build \
  && pnpm exec next-sitemap

ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["pnpm", "start"]
