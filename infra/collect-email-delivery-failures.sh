#!/usr/bin/env bash
# Runs the one-shot collector in the current production application container, with its existing environment.
set -euo pipefail

[[ $# == 0 ]] || { printf '%s\n' 'Usage: collect-email-delivery-failures.sh' >&2; exit 1; }
: "${EMAIL_DELIVERY_CONTAINER_FILTER:?Set the Docker filter selecting the production application container}"

exec 9>/run/lock/fcu-email-delivery.lock
flock --nonblock 9 || { printf '%s\n' 'Another email delivery collection is already running' >&2; exit 1; }

container="$(docker ps --quiet --filter status=running --filter "$EMAIL_DELIVERY_CONTAINER_FILTER")"
[[ -n "$container" && "$container" != *$'\n'* ]] || {
  printf '%s\n' 'Application container missing or ambiguous; check EMAIL_DELIVERY_CONTAINER_FILTER' >&2
  exit 1
}

docker exec --workdir /app "$container" pnpm exec tsx src/modules/email/server/collect-delivery-failures.ts </dev/null
