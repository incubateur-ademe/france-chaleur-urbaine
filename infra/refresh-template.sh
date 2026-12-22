#!/usr/bin/env bash
# Replaces fcu_template, the database every environment is cloned from, with an anonymized copy of production.
# Runs on the Coolify server as root (see infra/README.md). Nothing is installed there but its configuration:
#   ssh root@preprod.fcu.incubateur.ademe.dev 'bash -s' < infra/refresh-template.sh
#
# Configuration: /etc/fcu/refresh-template.env, readable by root only, a shell file setting
#   SOURCE_DATABASE_URL='postgres://<user>:<password>@<host>:<port>/<database>?sslmode=require'
# and, if needed, PG_CONTAINER (the shared PostgreSQL), JOBS (4) or MIN_FREE_GB (90).
#
# Production is dumped into a directory of the data volume, restored into fcu_template_next, which only a superuser
# can connect to, anonymized there, then swapped with fcu_template. Until the swap, a failure leaves fcu_template
# untouched and removes what the run created, except a complete dump: the next run within 24 hours starts from it
# instead of reading production again.
set -euo pipefail

log() { printf '\e[1;34m==>\e[0m %s\n' "$*" >&2; }
die() { printf '\e[1;31mErreur :\e[0m %s\n' "$*" >&2; exit 1; }

# The whole script is a function called on its last line: bash has read all of it before running anything, so a
# command reading its standard input cannot swallow the rest of the script, which arrives on that same input.
main() {
  local config_file=/etc/fcu/refresh-template.env
  [[ -f "$config_file" ]] || die "configuration absente : $config_file"
  [[ "$(stat --format=%a "$config_file")" == 600 ]] || die "$config_file doit être réservé à root (chmod 600)"
  # shellcheck disable=SC1090
  source "$config_file"
  [[ -n "${SOURCE_DATABASE_URL:-}" ]] || die "SOURCE_DATABASE_URL manquant dans $config_file"
  # Processes of the dump, each one a connection to production, then of the restore
  local jobs="${JOBS:-4}"
  # The dump of production and its restore (about 60 GB) must fit next to what is already there
  local min_free_gb="${MIN_FREE_GB:-90}"

  exec 9>/run/lock/fcu-refresh-template.lock
  flock --nonblock 9 || die "un rafraîchissement est déjà en cours"

  # pg, work_dir and swapped are global: the exit trap runs once the function has returned
  # Image tags can move after a pull while the running container keeps the previous image.
  pg="${PG_CONTAINER:-$(docker ps --quiet --filter label=com.docker.compose.service=postgres)}"
  [[ -n "$pg" && "$pg" != *$'\n'* ]] || die "conteneur PostgreSQL introuvable ou ambigu, à préciser par PG_CONTAINER"

  # The anonymization is run from the image of production, the one of the last commit of main: its code matches the
  # schema being dumped. Checked before the dump, which is long. A tag never changes content: an image already there
  # is not pulled again.
  local repository=incubateur-ademe/france-chaleur-urbaine main_commit
  main_commit="$(curl --fail --silent --show-error --header 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$repository/commits/main")"
  [[ "$main_commit" =~ ^[0-9a-f]{40}$ ]] || die "commit de main introuvable"
  local image="ghcr.io/$repository:$main_commit-prod"
  docker image inspect "$image" >/dev/null 2>&1 || docker pull --quiet "$image" >/dev/null \
    || die "image $image introuvable : la CI de main l'a-t-elle publiée ?"

  # The dump is read by pg_restore inside the container: it goes on the data volume, the only one both sides see
  local data_dir
  data_dir="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Source}}{{end}}{{end}}' "$pg")"
  [[ -d "$data_dir" ]] || die "volume de données de PostgreSQL introuvable"
  work_dir="$data_dir/refresh-template"
  local container_work_dir=/var/lib/postgresql/refresh-template dump=/var/lib/postgresql/refresh-template/production

  psql() { docker exec --interactive "$pg" psql --username=postgres --no-psqlrc --quiet --set=ON_ERROR_STOP=1 "$@"; }
  pg_restore() { docker exec "$pg" pg_restore --username=postgres --dbname=fcu_template_next "$@"; }

  swapped=false
  cleanup() {
    if $swapped; then
      rm --recursive --force "$work_dir"
    else
      # The complete dump stays for the next run. The database may still hold production data as it came.
      rm --recursive --force "$work_dir/production.partial" "$work_dir"/*.list
      psql --dbname=postgres --command='DROP DATABASE IF EXISTS fcu_template_next WITH (FORCE)' </dev/null || true
    fi
  }
  trap cleanup EXIT

  local free_gb
  free_gb="$(df --output=avail --block-size=1G "$data_dir" | tail --lines=1 | tr --delete ' ')"
  ((free_gb >= min_free_gb)) || die "$free_gb Go libres sur $data_dir, $min_free_gb requis (MIN_FREE_GB)"

  # The dump of a run that failed after it, less than 24 hours ago, is used again: production is not read twice.
  # The directory only takes its final name once the dump is complete.
  if [[ -n "$(find "$work_dir/production" -maxdepth 0 -mmin -1440 2>/dev/null)" ]]; then
    log "dump du $(date --reference="$work_dir/production" '+%d/%m à %H:%M') réutilisé ($free_gb Go libres)"
  else
    # pg_dump of the version of the shared PostgreSQL, on the network of the host: it reaches production like the
    # server does. The URL goes through the environment, out of the command line of docker.
    log "dump de la production ($jobs processus, $free_gb Go libres)"
    rm --recursive --force "$work_dir"
    mkdir --mode=700 "$work_dir"
    SOURCE_DATABASE_URL="$SOURCE_DATABASE_URL" docker run --rm --network host --env SOURCE_DATABASE_URL \
      --volume "$work_dir:/dump" "$(docker inspect --format '{{.Config.Image}}' "$pg")" \
      sh -c 'exec pg_dump --dbname="$SOURCE_DATABASE_URL" --format=directory --jobs="$1" --file=/dump/production.partial' \
      sh "$jobs" </dev/null
    mv "$work_dir/production.partial" "$work_dir/production"
  fi

  # CONNECTION LIMIT 0: no role but a superuser connects, so no environment can read the data before it is anonymized
  log "restauration dans fcu_template_next"
  psql --dbname=postgres <<'SQL'
DROP DATABASE IF EXISTS fcu_template_old;
DROP DATABASE IF EXISTS fcu_template_next WITH (FORCE);
CREATE DATABASE fcu_template_next OWNER fcu CONNECTION LIMIT 0;
SQL
  # Everything is restored as fcu, which then owns it like it owns what the migrations create. Except the extensions
  # of production, created by the superuser (PostGIS cannot be created by fcu), after the schemas they may live in.
  # An extension this server does not have is left out: if the schema of the application needs it, the restore of
  # what depends on it fails.
  docker exec "$pg" pg_restore --list "$dump" >"$work_dir/toc.list"
  psql --dbname=postgres --tuples-only --no-align --command='SELECT name FROM pg_available_extensions' </dev/null \
    >"$work_dir/available.list"
  grep ' SCHEMA - ' "$work_dir/toc.list" >"$work_dir/schemas.list" || true
  awk 'NR == FNR { available[$1]; next }
    $4 == "EXTENSION" && $5 == "-" { if ($6 in available) print; else print $6 > "/dev/stderr" }' \
    "$work_dir/available.list" "$work_dir/toc.list" >"$work_dir/extensions.list" 2>"$work_dir/missing.list"
  [[ ! -s "$work_dir/missing.list" ]] || log "extensions absentes de ce serveur, ignorées : $(paste --serial --delimiters=' ' "$work_dir/missing.list")"
  # The rows and sequence values of a table the dump does not define belong to an extension (spatial_ref_sys, the
  # settings of the PostGIS geocoder): they are left out, each extension brings its own.
  awk 'NR == FNR {
      if (($4 == "TABLE" && $5 != "DATA") || ($4 == "SEQUENCE" && $5 != "SET" && $5 != "OWNED")) defined[$5 "." $6]
      next
    }
    ($4 == "SCHEMA" || $4 == "EXTENSION") && $5 == "-" { next }
    (($4 == "TABLE" && $5 == "DATA") || ($4 == "SEQUENCE" && $5 == "SET")) && !(($6 "." $7) in defined) { next }
    { print }' "$work_dir/toc.list" "$work_dir/toc.list" >"$work_dir/rest.list"
  pg_restore --role=fcu --no-owner --no-privileges --use-list="$container_work_dir/schemas.list" "$dump"
  pg_restore --use-list="$container_work_dir/extensions.list" "$dump"
  pg_restore --role=fcu --no-owner --no-privileges --no-comments --jobs="$jobs" \
    --use-list="$container_work_dir/rest.list" "$dump"

  # The container shares the network of PostgreSQL, where a local connection needs no password
  log "anonymisation avec $image"
  DATABASE_URL=postgres://postgres@127.0.0.1:5432/fcu_template_next \
    docker run --rm --network "container:$pg" --env DATABASE_URL "$image" pnpm cli db:anonymize --yes </dev/null

  log "contrôles"
  psql --dbname=fcu_template_next <<'SQL'
DO $$
BEGIN
  ASSERT EXISTS (SELECT FROM users WHERE role = 'admin'), 'aucun administrateur : restauration incomplète ?';
  ASSERT EXISTS (SELECT FROM demands), 'aucune demande : restauration incomplète ?';
  ASSERT EXISTS (SELECT FROM reseaux_de_chaleur), 'aucun réseau de chaleur : restauration incomplète ?';
  ASSERT NOT EXISTS (SELECT FROM users WHERE role <> 'admin' AND email NOT LIKE '%@fcu.local'),
    'des comptes non administrateurs ne sont pas anonymisés';
  ASSERT NOT EXISTS (SELECT FROM demands WHERE legacy_values->>'Mail' NOT LIKE '%@fcu.local'),
    'des demandes ne sont pas anonymisées';
END
$$;
SQL

  # VACUUM FULL rewrites the tables the anonymization changed (the only ones updated since the restore): an UPDATE
  # leaves the previous version of each row in the files, and a plain VACUUM does not erase it. Every clone would
  # carry them.
  # VACUUM (FREEZE, ANALYZE) then marks every page as visible to all and computes the planner statistics. A restore
  # does neither, and autovacuum never enters a database that allows no connection: each clone would start without
  # statistics, and its first VACUUM of a table would rewrite every page of it, which the clone then stops sharing
  # with the template.
  log "nettoyage des anciennes versions de lignes et gel"
  psql --dbname=fcu_template_next <<'SQL'
SELECT format('VACUUM (FULL) %I.%I', schemaname, relname) FROM pg_stat_user_tables WHERE n_tup_upd + n_tup_del > 0 \gexec
VACUUM (FREEZE, ANALYZE);
SQL

  # A template cannot be cloned while a session is connected to it: no connection is allowed (see postgres-init.sql)
  log "bascule"
  psql --dbname=postgres <<'SQL'
ALTER DATABASE fcu_template_next CONNECTION LIMIT -1;
BEGIN;
ALTER DATABASE fcu_template IS_TEMPLATE false;
ALTER DATABASE fcu_template RENAME TO fcu_template_old;
ALTER DATABASE fcu_template_next RENAME TO fcu_template;
ALTER DATABASE fcu_template ALLOW_CONNECTIONS false IS_TEMPLATE true;
COMMIT;
SQL
  swapped=true
  psql --dbname=postgres --command='DROP DATABASE fcu_template_old' </dev/null

  log "fcu_template remplacée : $(psql --dbname=postgres --tuples-only --no-align --command="SELECT pg_size_pretty(pg_database_size('fcu_template'))" </dev/null), $(df --output=avail --human-readable "$data_dir" | tail --lines=1 | tr --delete ' ') libres"
}

main "$@"
