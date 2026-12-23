#!/bin/bash
set -euo pipefail

# Swaps the @incubateur-ademe/france-chaleur-urbaine-publicodes npm dependency for a
# development branch of the publicodes repository, built from source.
# Runs in GitHub Actions CI before the checks, and in the image build (infra/Dockerfile)
# before `pnpm build`.
#
# Branch resolution:
# 1. PUBLICODES_BRANCH env var if set (the build fails if the branch does not exist)
# 2. The current fcu branch (GITHUB_HEAD_REF on a pull request or GITHUB_REF_NAME in
#    GitHub Actions and in the image build), if a branch with the same name exists on
#    the publicodes repository (dev/main/tags excluded)
# Otherwise the script is a no-op and the published npm version is kept.

PUBLICODES_REPO_URL="https://github.com/incubateur-ademe/france-chaleur-urbaine-publicodes.git"
PUBLICODES_DIR="france-chaleur-urbaine-publicodes"

publicodes_branch_exists() {
  git ls-remote --exit-code --heads "$PUBLICODES_REPO_URL" "$1" > /dev/null
}

branch="${PUBLICODES_BRANCH:-}"

if [ -n "$branch" ]; then
  if ! publicodes_branch_exists "$branch"; then
    echo "PUBLICODES_BRANCH=$branch does not exist on $PUBLICODES_REPO_URL" >&2
    exit 1
  fi
else
  candidate=""
  if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ "${GITHUB_REF_TYPE:-}" = "branch" ]; then
    # On a pull_request event GITHUB_REF_NAME is "<number>/merge": the branch name is in GITHUB_HEAD_REF
    candidate="${GITHUB_HEAD_REF:-${GITHUB_REF_NAME:-}}"
  fi
  case "$candidate" in
    "" | dev | main) candidate="" ;;
  esac
  if [ -n "$candidate" ] && publicodes_branch_exists "$candidate"; then
    branch="$candidate"
  fi
fi

if [ -z "$branch" ]; then
  echo "No matching publicodes branch, keeping the published version"
  exit 0
fi

echo "Using publicodes branch $branch"
rm -rf "$PUBLICODES_DIR"
git clone --branch "$branch" --depth 1 "$PUBLICODES_REPO_URL" "$PUBLICODES_DIR"
pnpm -C "$PUBLICODES_DIR" install
pnpm -C "$PUBLICODES_DIR" run build
pnpm add "file:$PUBLICODES_DIR"
