# syntax=docker/dockerfile:1

# Production on Coolify. No application code is built here: this file picks the image the CI published for the commit
# (infra/Dockerfile), applies the migrations and gives the container its role. Two Coolify applications use it, one
# per target (see infra/README.md): Coolify replaces a single-container application without interruption, which it
# cannot do for a Compose one.
#
# SOURCE_COMMIT is the commit Coolify deploys. IMAGE_ENVIRONMENT is the second half of the image tag: `prod`, or the
# name of another environment (`preprod`) to rehearse this setup with its image.
ARG SOURCE_COMMIT
ARG IMAGE_ENVIRONMENT=prod
FROM ghcr.io/incubateur-ademe/france-chaleur-urbaine:${SOURCE_COMMIT}-${IMAGE_ENVIRONMENT} AS release

# Pre-deployment step: the pending migrations are applied with the code of the new release, while the containers of
# the previous one keep running. A failure fails the build, and Coolify then replaces nothing. Both targets go through
# it, the migrator makes the second build wait for the first.
# Coolify's own pre-deployment command cannot do this: it runs in the container of the previous release.
#
# DATABASE_URL is a build argument, not a BuildKit secret: with its build secrets on, Coolify passes SOURCE_COMMIT as a
# secret as well, which the FROM above cannot read. The value stays in the history of an image that never leaves the
# server, where the environment of the running container already holds it.
ARG DATABASE_URL
RUN : "${DATABASE_URL:?}" && pnpm db:migrate

FROM release AS web
# Coolify starts the new container next to the old one, and removes the old one once this check passes
HEALTHCHECK --interval=5s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "--eval", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["pnpm", "start"]

FROM release AS clock
CMD ["pnpm", "start:clock"]
