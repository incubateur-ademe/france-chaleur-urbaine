#!/usr/bin/env bash
# Sauvegarde hors hébergeur de la production FCU, chiffrée avec age vers la clé publique configurée (la clé secrète ne
# sert qu'au déchiffrement : scripts/backup/decrypt-backup.sh). Contenu d'un run : une sauvegarde logique de la base
# managée Scaleway, créée pour l'occasion, les métadonnées de l'hébergement (instance, sauvegardes, commit déployé,
# variables d'environnement de Coolify si son accès est configuré), tous les docs Grist de l'organisation, bundle git
# du dépôt.
# Les sauvegardes automatiques de Scaleway sont des instantanés du volume, qui ne sortent pas de Scaleway : seule une
# sauvegarde logique s'exporte. Elle est téléchargée par son URL signée, sans passer en clair sur le disque.
# Scaleway est appelé par la CLI `scw`, avec le profil déjà configuré sur le poste (`scw init`).
# Configuration : scripts/backup/.env (voir .env.example).
# Usage : pnpm backup:prod [dossier-de-run-existant]  (reprise : les fichiers déjà présents ne sont pas refaits)
# Ne pas modifier ce fichier pendant qu'un run tourne : bash le lit au fil de l'exécution.
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_dir="$(cd "$script_dir/../.." && pwd)"

# shellcheck disable=SC1091
[[ -f "$script_dir/.env" ]] && source "$script_dir/.env"

: "${FCU_BACKUP_DIR:?FCU_BACKUP_DIR manquant (dossier cible, ex: le partage NAS monté)}"
: "${FCU_BACKUP_AGE_PUBLIC_KEY:?FCU_BACKUP_AGE_PUBLIC_KEY manquant (clé publique age, générée par age-keygen)}"
scw_instance="${FCU_BACKUP_SCW_INSTANCE:-fcu-pg-prod}"
scw_database="${FCU_BACKUP_SCW_DATABASE:-fcu_prod}"
scw_region="${FCU_BACKUP_SCW_REGION:-fr-par}"
github_repo="incubateur-ademe/france-chaleur-urbaine"
# Nom des sauvegardes créées par ce script, et durée pendant laquelle Scaleway les garde
backup_prefix="sauvegarde-hors-hebergeur"
backup_retention="7 days"
grist_url="${FCU_BACKUP_GRIST_URL:-https://grist.numerique.gouv.fr}"
grist_org="${FCU_BACKUP_GRIST_ORG:-fcu}"
grist_workspaces="${FCU_BACKUP_GRIST_WORKSPACES:-}"
git_bundle="${FCU_BACKUP_GIT_BUNDLE:-true}"

log() { printf '\e[1;34m==>\e[0m %s\n' "$*" >&2; }
die() { printf '\e[1;31mErreur :\e[0m %s\n' "$*" >&2; exit 1; }

for tool in scw age curl git jq tar sha256sum; do
  command -v "$tool" >/dev/null || die "outil manquant : $tool"
done

[[ -d "$FCU_BACKUP_DIR" && -w "$FCU_BACKUP_DIR" ]] || die "dossier cible absent ou non inscriptible (NAS monté ?) : $FCU_BACKUP_DIR"

# Appel de l'API des bases managées par la CLI, en JSON. Le profil est celui de la CLI, ou FCU_BACKUP_SCW_PROFILE.
scw_rdb() { scw ${FCU_BACKUP_SCW_PROFILE:+--profile "$FCU_BACKUP_SCW_PROFILE"} rdb "$@" region="$scw_region" --output json; }

# Chiffre stdin vers $1 (.part puis renommage), écrit le sha256 du fichier chiffré dans $1.sha256.
# $2 = progress : affiche en continu le volume écrit et le débit (pour les gros flux).
# L'écriture passe par dd en blocs de 4 Mo : sur un partage monté via gvfs/fuse, chaque écriture est un aller-retour
# SMB et les petits blocs sortis d'un pipe plafonnent vers 1 Mo/s (mesuré : 0,9 Mo/s contre 21 Mo/s avec dd).
encrypt_to() {
  local dest="$1" dd_status="${2:-none}" fifo sha_pid
  fifo="$(mktemp -u -p "$tmp_dir")"
  mkfifo "$fifo"
  sha256sum <"$fifo" | cut -d' ' -f1 >"$dest.sha256" &
  sha_pid=$!
  age --recipient "$FCU_BACKUP_AGE_PUBLIC_KEY" | tee "$fifo" | dd bs=4M iflag=fullblock status="$dd_status" of="$dest.part"
  wait "$sha_pid"
  rm -f "$fifo"
  mv "$dest.part" "$dest"
  log "écrit $(basename "$dest") ($(stat -c %s "$dest" | numfmt --to=iec-i --suffix=o))"
}

# Un fichier chiffré n'est renommé (sans .part) qu'une fois complet : présent avec son sha256 = rien à refaire
already_done() { [[ -f "$1" && -f "$1.sha256" ]] && log "déjà présent : $(basename "$1")"; }

safe_name() { iconv -f UTF-8 -t ASCII//TRANSLIT | tr -c 'A-Za-z0-9._-' '_' | tr -s '_' | sed 's/_*$//'; }

# --- Instance de la base managée ---
instance_id="$(scw_rdb instance list name="$scw_instance" | jq -r --arg name "$scw_instance" '[.[] | select(.name == $name)][0].id // empty')" \
  || die "CLI scw refusée : la configurer avec scw init, ou choisir un profil avec FCU_BACKUP_SCW_PROFILE"
[[ -n "$instance_id" ]] || die "instance $scw_instance introuvable dans la région $scw_region"

# --- Sauvegarde logique : celle de ce script si elle a moins de 24 heures (reprise d'un run), sinon une nouvelle ---
backup_of() { scw_rdb backup get "$1"; }
backup_id="$(scw_rdb backup list instance-id="$instance_id" | jq -r --arg prefix "$backup_prefix-" --arg database "$scw_database" \
  --arg since "$(date --utc --date='24 hours ago' +%Y-%m-%dT%H:%M:%SZ)" \
  '[.[] | select((.name | startswith($prefix)) and .database_name == $database and .status == "ready" and .created_at >= $since)]
    | sort_by(.created_at) | last | (.ID // .id) // empty')"
if [[ -n "$backup_id" ]]; then
  log "sauvegarde Scaleway de moins de 24 heures reprise : $backup_id"
else
  log "création d'une sauvegarde de $scw_database sur $scw_instance (plusieurs minutes, la base reste en service)"
  backup_id="$(scw_rdb backup create instance-id="$instance_id" database-name="$scw_database" \
    name="$backup_prefix-$(date --utc +%Y%m%d-%H%M)" expires-at="$(date --utc --date="+$backup_retention" +%Y-%m-%dT%H:%M:%SZ)" \
    | jq -r '(.ID // .id) // empty')"
  [[ -n "$backup_id" ]] || die "création de la sauvegarde Scaleway échouée"
  scw_rdb backup wait "$backup_id" timeout=3h >/dev/null
fi
backup_json="$(backup_of "$backup_id")"
[[ "$(jq -r .status <<<"$backup_json")" == "ready" ]] || die "sauvegarde Scaleway $backup_id en statut $(jq -r .status <<<"$backup_json")"
backup_name="$(jq -r .name <<<"$backup_json")"
backup_date="$(jq -r .created_at <<<"$backup_json")"
backup_size="$(jq -r .size <<<"$backup_json" | numfmt --to=iec-i --suffix=o)"

# Commit déployé en production : le dernier déploiement que la CI a enregistré sur GitHub (dépôt public, sans jeton)
deployed_ref="$(curl --fail --silent --show-error "https://api.github.com/repos/$github_repo/deployments?environment=prod&per_page=1" \
  | jq -r '.[0].sha // empty' || true)"
[[ -n "$deployed_ref" ]] || deployed_ref="inconnu"

if [[ $# -ge 1 ]]; then
  run_dir="$1"
  [[ -d "$run_dir" ]] || die "dossier de reprise introuvable : $run_dir"
  log "reprise dans $run_dir"
else
  run_dir="$FCU_BACKUP_DIR/$(date +%Y-%m-%d_%H%M)"
  mkdir -p "$run_dir"
  log "sauvegarde dans $run_dir"
fi
log "base : sauvegarde Scaleway $backup_name du $backup_date ($backup_size), déploiement $deployed_ref"

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir" "$run_dir"/*.part' EXIT

# --- Métadonnées de l'hébergement (les variables d'environnement sont des secrets, donc chiffrées) ---
log "métadonnées de l'hébergement"
scw_rdb instance get "$instance_id" >"$tmp_dir/instance.json"
scw_rdb backup list instance-id="$instance_id" >"$tmp_dir/backups.json"
scw_rdb snapshot list instance-id="$instance_id" >"$tmp_dir/snapshots.json"
printf '%s\n' "$deployed_ref" >"$tmp_dir/deployed-git-ref.txt"
if [[ -n "${FCU_BACKUP_COOLIFY_URL:-}" && -n "${FCU_BACKUP_COOLIFY_TOKEN:-}" && -n "${FCU_BACKUP_COOLIFY_APPS:-}" ]]; then
  for app in $FCU_BACKUP_COOLIFY_APPS; do
    curl --fail --silent --show-error --header "Authorization: Bearer $FCU_BACKUP_COOLIFY_TOKEN" \
      "$FCU_BACKUP_COOLIFY_URL/api/v1/applications/$app/envs" | jq . >"$tmp_dir/coolify-env-$app.json"
  done
else
  log "accès à Coolify non configuré : variables d'environnement de la production ignorées"
fi
tar -C "$tmp_dir" -cf - . | encrypt_to "$run_dir/hebergement-meta.tar.age"
rm -f "$tmp_dir"/*.json "$tmp_dir"/*.txt

# --- Base de données : flux direct URL signée → age → cible, aucun clair sur disque ---
db_file="$run_dir/db-$backup_id.dump.age"
if ! already_done "$db_file"; then
  download_url="$(jq -r '.download_url // empty' <<<"$backup_json")"
  # L'URL d'un export précédent a une durée de vie : `date` compare son échéance à maintenant
  download_expiry="$(jq -r '.download_url_expires_at // empty' <<<"$backup_json")"
  if [[ -z "$download_url" || -z "$download_expiry" || "$(date --date="$download_expiry" +%s)" -le "$(($(date +%s) + 3600))" ]]; then
    log "export de la sauvegarde"
    scw_rdb backup export "$backup_id" >/dev/null
    scw_rdb backup wait "$backup_id" timeout=3h >/dev/null
    download_url="$(backup_of "$backup_id" | jq -r '.download_url // empty')"
  fi
  [[ -n "$download_url" ]] || die "URL de téléchargement de la sauvegarde introuvable"
  log "téléchargement de la base ($backup_size attendus, volume chiffré équivalent)"
  curl --fail --silent --show-error "$download_url" | encrypt_to "$db_file" progress
fi

# --- Grist : fichier .grist complet (SQLite, réimportable tel quel) de chaque doc des workspaces de l'organisation ---
grist_docs=()
if [[ -n "${GRIST_API_KEY:-}" ]]; then
  grist_auth=(--header "Authorization: Bearer $GRIST_API_KEY")
  while IFS=$'\t' read -r workspace doc_id doc_name; do
    [[ -z "$grist_workspaces" || " $grist_workspaces " == *" $workspace "* ]] || continue
    grist_docs+=("$workspace / $doc_name ($doc_id)")
    grist_file="$run_dir/grist-$(safe_name <<<"$workspace")-$(safe_name <<<"$doc_name")-$doc_id.grist.age"
    already_done "$grist_file" && continue
    log "doc Grist « $workspace / $doc_name »"
    curl --fail --silent --show-error "${grist_auth[@]}" "$grist_url/api/docs/$doc_id/download?nohistory=true" \
      | encrypt_to "$grist_file"
  done < <(curl --fail --silent --show-error "${grist_auth[@]}" "$grist_url/api/orgs/$grist_org/workspaces" \
    | jq -r '.[] | .name as $ws | .docs[] | [$ws, .id, .name] | @tsv')
else
  log "GRIST_API_KEY absente : docs Grist ignorés"
fi

# --- Dépôt git (toutes les branches et tags) ---
if [[ "$git_bundle" == "true" ]] && ! already_done "$run_dir/repo.bundle.age"; then
  log "bundle git du dépôt"
  git -C "$repo_dir" bundle create - --all 2>/dev/null | encrypt_to "$run_dir/repo.bundle.age"
fi

# --- Manifeste en clair : quoi, quand, et empreintes des fichiers chiffrés ---
files_json="$(
  for sha_file in "$run_dir"/*.sha256; do
    file="${sha_file%.sha256}"
    jq -n --arg name "$(basename "$file")" --arg sha256 "$(cat "$sha_file")" --argjson bytes "$(stat -c %s "$file")" \
      '{name: $name, sha256: $sha256, bytes: $bytes}'
  done | jq -s .
)"
jq -n \
  --arg created_at "$(date -Iseconds)" --arg instance "$scw_instance" --arg database "$scw_database" --arg deployed_ref "$deployed_ref" \
  --arg backup_id "$backup_id" --arg backup_name "$backup_name" --arg backup_date "$backup_date" --arg backup_size "$backup_size" \
  --arg public_key "$FCU_BACKUP_AGE_PUBLIC_KEY" --argjson files "$files_json" \
  --args '{created_at: $created_at, database: {instance: $instance, name: $database}, deployed_git_ref: $deployed_ref,
    database_backup: {id: $backup_id, name: $backup_name, created_at: $backup_date, size: $backup_size},
    grist_docs: $ARGS.positional, age_public_key: $public_key, files: $files}' "${grist_docs[@]}" \
  >"$run_dir/manifest.json"

log "terminé : $run_dir"
