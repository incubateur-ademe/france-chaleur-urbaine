#!/usr/bin/env bash
# Removes databases of closed pull requests from the shared non-production PostgreSQL.
# Run on the Coolify server as root. See infra/README.md.
set -euo pipefail

log() { printf '%s\n' "$*" >&2; }
die() { log "Error: $*"; exit 1; }

# Read the whole script before executing it, including when piped through SSH.
main() {
  (( $# == 0 )) || die 'Usage: cleanup-review-databases.sh'

  exec 9>/run/lock/fcu-cleanup-review-databases.lock
  flock --nonblock 9 || die 'Another cleanup is already running'

  local pg
  # Image tags can move after a pull while the running container keeps the previous image.
  pg="${PG_CONTAINER:-$(docker ps --quiet --filter label=com.docker.compose.service=postgres)}"
  [[ -n "$pg" && "$pg" != *$'\n'* ]] || die 'PostgreSQL container missing or ambiguous; set PG_CONTAINER'

  local repository=incubateur-ademe/france-chaleur-urbaine
  local databases database number response state
  local -a candidates=()

  databases="$(docker exec "$pg" psql --username=postgres --dbname=postgres --no-psqlrc \
    --set=ON_ERROR_STOP=1 --tuples-only --no-align \
    --command="SELECT datname FROM pg_database WHERE datname ~ '^fcu_web-pr-[1-9][0-9]*$' ORDER BY datname" </dev/null)"

  pull_request_state() {
    response="$(curl --fail --silent --show-error --connect-timeout 10 --max-time 30 --retry 2 \
      --header 'Accept: application/vnd.github+json' \
      "https://api.github.com/repos/$repository/pulls/$number")" || die "GitHub request failed for PR #$number"

    # A missing PR, rate limit or unexpected response must never authorize a deletion.
    state="$(jq --exit-status --raw-output --argjson number "$number" '
      if type == "object" and .number == $number and (.state == "open" or .state == "closed")
      then .state else error("Invalid pull request response") end
    ' <<<"$response")" || die "Invalid GitHub response for PR #$number"
  }

  # Validate every response before the first deletion: a failed inventory changes nothing.
  while IFS= read -r database; do
    [[ -n "$database" ]] || continue
    [[ "$database" =~ ^fcu_web-pr-[1-9][0-9]*$ ]] || die "Unexpected database name: $database"

    number="${database#fcu_web-pr-}"
    pull_request_state

    if [[ "$state" == closed ]]; then
      candidates+=("$database")
      log "Candidate: $database (PR #$number closed)"
    else
      log "Keep: $database (PR #$number open)"
    fi
  done <<<"$databases"

  for database in "${candidates[@]}"; do
    number="${database#fcu_web-pr-}"

    # A PR may have reopened during the inventory; check again immediately before dropping.
    pull_request_state
    if [[ "$state" == open ]]; then
      log "Keep: $database (PR #$number reopened)"
      continue
    fi

    # Do not terminate sessions: a still-running app or deployment must block the drop.
    docker exec "$pg" dropdb --username=postgres --maintenance-db=postgres --if-exists -- "$database" </dev/null
    log "Removed: $database"
  done
}

main "$@"
