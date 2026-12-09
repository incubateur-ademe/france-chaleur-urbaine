#!/usr/bin/env bash
# Copies a PostgreSQL database into another one: dump of the source, restore into the target, then a comparison of the
# two. Written to move production to a managed PostgreSQL (Scaleway), where no role is a superuser: everything is
# restored as the role of the target URL, which then owns it.
# Runs on any machine that reaches both databases and has Docker, nothing else is installed (see infra/README.md):
#   infra/copy-database.sh [configuration file]
#   ssh root@<server> 'bash -s' < infra/copy-database.sh
#
# Configuration: /etc/fcu/copy-database.env by default, readable by its owner only, a shell file setting
#   SOURCE_DATABASE_URL='postgres://<user>:<password>@<host>:<port>/<database>?sslmode=require'
#   TARGET_DATABASE_URL='postgres://<user>:<password>@<host>:<port>/<database>?sslmode=require'
# and, if needed, JOBS (4), WORK_DIR (/var/tmp/fcu-copy-database, where the dump is written) or IGNORED_EXTENSIONS: the
# extensions of the source the target does not offer and the application does not use, separated by spaces.
#
# The source is only read, and nothing stops it from changing during the copy: to move for good, stop what writes to it
# first. The target is never emptied: a database that already holds tables is refused. The dump, which holds the data of
# the source as it is, is removed when the script ends.
set -euo pipefail

log() { printf '\e[1;34m==>\e[0m %s\n' "$*" >&2; }
die() { printf '\e[1;31mErreur :\e[0m %s\n' "$*" >&2; exit 1; }

# The whole script is a function called on its last line: bash has read all of it before running anything, so a
# command reading its standard input cannot swallow the rest of the script, which arrives on that same input.
main() {
  local config_file="${1:-/etc/fcu/copy-database.env}"
  [[ -f "$config_file" ]] || die "configuration absente : $config_file"
  [[ "$(stat --format=%a "$config_file")" == 600 ]] || die "$config_file doit être réservé à son propriétaire (chmod 600)"
  # shellcheck disable=SC1090
  source "$config_file"
  [[ -n "${SOURCE_DATABASE_URL:-}" ]] || die "SOURCE_DATABASE_URL manquant dans $config_file"
  [[ -n "${TARGET_DATABASE_URL:-}" ]] || die "TARGET_DATABASE_URL manquant dans $config_file"
  # Processes of the dump, each one a connection to the source, then of the restore
  local jobs="${JOBS:-4}" ignored_extensions="${IGNORED_EXTENSIONS:-}"

  # work_dir and image are global: the exit trap and the functions below outlive this one
  work_dir="${WORK_DIR:-/var/tmp/fcu-copy-database}"
  rm --recursive --force "$work_dir"
  mkdir --mode=700 "$work_dir"
  trap 'rm --recursive --force "$work_dir"' EXIT

  # A client tool of PostgreSQL, on the network of the host: it reaches the databases like the machine does. The URL
  # goes through the environment, out of the command line of docker. The user of the host owns what is written.
  tool() { # tool <source|target> <command> [arguments]
    local url="${1^^}_DATABASE_URL" command="$2"
    shift 2
    DATABASE_URL="${!url}" docker run --quiet --rm --interactive --network host \
      --user "$(id --user):$(id --group)" --env DATABASE_URL --volume "$work_dir:/work" "$image" \
      sh -c 'exec "$0" --dbname="$DATABASE_URL" "$@"' "$command" "$@"
  }
  query() { # query <source|target> [psql arguments]: the result, one row per line
    local database="$1"
    shift
    tool "$database" psql --no-psqlrc --quiet --tuples-only --no-align --set=ON_ERROR_STOP=1 "$@"
  }

  # pg_dump and pg_restore are those of the newer of the two servers: pg_dump cannot read a server newer than itself,
  # and pg_restore loads into any version. Any psql can ask for the versions.
  image=postgres:18
  local source_version target_version
  source_version="$(query source --command='SHOW server_version_num' </dev/null)"
  target_version="$(query target --command='SHOW server_version_num' </dev/null)"
  source_version=$((source_version / 10000)) target_version=$((target_version / 10000))
  image="postgres:$((source_version > target_version ? source_version : target_version))"
  # PostgreSQL does not guarantee that a dump loads into an older version: what the target does not know fails, and
  # is listed with the other errors of the restore
  ((target_version >= source_version)) \
    || log "la cible (PostgreSQL $target_version) est plus ancienne que la source ($source_version) : restauration non garantie, ses erreurs éventuelles sont listées plus bas"

  # A table an extension created does not count: the target may come with some
  local user_tables="FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r' AND n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
      AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')"
  [[ "$(query target --command="SELECT count(*) $user_tables" </dev/null)" == 0 ]] \
    || die "la cible contient déjà des tables : la recréer vide avant de relancer"

  # Checked before the dump, which is long: an extension the target cannot create fails the restore of what uses it
  local missing_extensions
  query source --command="SELECT extname FROM pg_extension WHERE extname <> 'plpgsql'" </dev/null | sort >"$work_dir/source-extensions"
  query target --command='SELECT name FROM pg_available_extensions' </dev/null | sort >"$work_dir/target-extensions"
  tr --squeeze-repeats ' ' '\n' <<<"$ignored_extensions" | sort >"$work_dir/ignored-extensions"
  missing_extensions="$(comm -23 "$work_dir/source-extensions" "$work_dir/target-extensions" | comm -23 - "$work_dir/ignored-extensions" | paste --serial --delimiters=' ')"
  [[ -z "$missing_extensions" ]] \
    || die "extensions de la source absentes de la cible : $missing_extensions. Les installer, ou les lister dans IGNORED_EXTENSIONS si l'application ne s'en sert pas"

  log "dump de la source, PostgreSQL $source_version, $(query source --command='SELECT pg_size_pretty(pg_database_size(current_database()))' </dev/null) ($jobs processus, $(df --output=avail --human-readable "$work_dir" | tail --lines=1 | tr --delete ' ') libres dans $work_dir)"
  tool source pg_dump --format=directory --jobs="$jobs" --file=/work/dump </dev/null

  # Left out of the restore:
  # - the schemas the target already has, which an extension installed there may have created;
  # - the ignored extensions and their comments;
  # - the rows and sequence values of the tables of every extension. The dump defines none of these tables, each
  #   extension creates its own, but carries an entry for those an extension lets users add rows to (the reference
  #   systems of PostGIS), which fails when the version on the target has other columns. The application writes to
  #   none of them.
  docker run --quiet --rm --user "$(id --user):$(id --group)" --volume "$work_dir:/work" "$image" pg_restore --list /work/dump \
    </dev/null >"$work_dir/toc.list"
  query source >"$work_dir/extension-relations" <<'SQL'
SELECT n.nspname || ' ' || c.relname
FROM pg_depend d
JOIN pg_class c ON c.oid = d.objid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE d.classid = 'pg_class'::regclass AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e';
SQL
  query target --command='SELECT nspname FROM pg_namespace' </dev/null >"$work_dir/target-schemas"
  awk 'FILENAME == ARGV[1] { if ($1 != "") extensions[$1]; next }
    FILENAME == ARGV[2] { relations[$1 " " $2]; next }
    FILENAME == ARGV[3] { schemas[$1]; next }
    $4 == "SCHEMA" && $5 == "-" && $6 in schemas { next }
    $4 == "EXTENSION" && $5 == "-" && $6 in extensions { next }
    $4 == "COMMENT" && $6 == "EXTENSION" && $7 in extensions { next }
    (($4 == "TABLE" && $5 == "DATA") || ($4 == "SEQUENCE" && $5 == "SET")) && ($6 " " $7) in relations { next }
    { print }' "$work_dir/ignored-extensions" "$work_dir/extension-relations" "$work_dir/target-schemas" \
    "$work_dir/toc.list" >"$work_dir/restore.list"

  # An error does not stop the restore: all of them are listed in one run, and the comparison below still runs
  log "restauration dans la cible, PostgreSQL $target_version"
  local restore_status=0
  tool target pg_restore --no-owner --no-privileges --jobs="$jobs" --use-list=/work/restore.list /work/dump </dev/null \
    || restore_status=$?

  # A restore computes no planner statistics and marks no page as visible to all: the first queries would be slow.
  # The role does not own the system catalogs, whose warnings are silenced.
  log "statistiques du planificateur"
  query target --command='SET client_min_messages = error' --command='VACUUM (ANALYZE)' </dev/null

  # Exact row count of every table, extensions aside: their tables depend on the version installed on each side
  log "comparaison du nombre de lignes de chaque table"
  local database
  for database in source target; do
    query "$database" >"$work_dir/$database-counts" <<SQL
SELECT format('%I.%I', n.nspname, c.relname) || ' ' ||
  (xpath('/row/count/text()', query_to_xml(format('SELECT count(*) FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
$user_tables
ORDER BY 1;
SQL
  done
  local differences=0
  diff --unified=0 --label=source --label=cible "$work_dir/source-counts" "$work_dir/target-counts" >&2 || differences=$?

  ((restore_status == 0)) || die "la restauration a signalé des erreurs, listées plus haut : la copie est à examiner avant tout usage"
  ((differences == 0)) || die "des tables n'ont pas le même nombre de lignes, listées ci-dessus : attendu si la source a été modifiée depuis le début du dump, anormal sinon"
  log "copie terminée en $((SECONDS / 60)) min : $(wc --lines <"$work_dir/target-counts") tables, toutes au même nombre de lignes, $(query target --command='SELECT pg_size_pretty(pg_database_size(current_database()))' </dev/null)"
}

main "$@"
