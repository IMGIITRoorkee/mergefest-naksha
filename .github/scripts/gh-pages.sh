#!/usr/bin/env bash
set -euo pipefail

# Safely updates gh-pages with retries so concurrent site deploys,
# PR previews, and cleanups never overwrite each other or fail on push races.
MODE="${1:?Usage: gh-pages.sh <site|preview|cleanup> [arg]}"
ARG="${2:-}"

WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT

git config --global user.name "github-actions[bot]"
git config --global user.email "41898282+github-actions[bot]@users.noreply.github.com"
gh auth setup-git

REMOTE_URL="https://github.com/${GITHUB_REPOSITORY}.git"

for attempt in $(seq 1 15); do
  rm -rf "${WORKDIR:?}/repo"
  mkdir -p "$WORKDIR/repo"
  cd "$WORKDIR/repo"
  git init -q
  git remote add origin "$REMOTE_URL"

  if git fetch -q --depth=1 origin gh-pages 2>/dev/null; then
    git checkout -q -b gh-pages FETCH_HEAD
  else
    if [ "$MODE" = "cleanup" ]; then
      echo "No gh-pages branch exists yet; nothing to clean up."
      exit 0
    fi
    git checkout -q --orphan gh-pages
  fi

  case "$MODE" in
    site)
      # Replace root site files while preserving pr-<number>/ directories.
      find . -mindepth 1 -maxdepth 1 ! -name '.git' ! -name 'pr-*' -exec rm -rf -- {} +
      cp -r "$GITHUB_WORKSPACE/$ARG"/. .
      COMMIT_MSG="Publish site from ${GITHUB_SHA}"
      ;;

    preview)
      if ! [[ "$ARG" =~ ^[0-9]+$ ]]; then
        echo "Invalid PR number: $ARG"
        exit 1
      fi
      # Re-check PR state on every attempt so a PR closed mid-deploy never restores its folder.
      state="$(gh api "repos/${GITHUB_REPOSITORY}/pulls/${ARG}" --jq .state)"
      if [ "$state" != "open" ]; then
        echo "Pull request #${ARG} is ${state}; skipping preview deploy."
        exit 0
      fi
      rm -rf -- "pr-${ARG}"
      mkdir -p "pr-${ARG}"
      cp -r "$GITHUB_WORKSPACE/preview/site"/. "pr-${ARG}/"
      COMMIT_MSG="Preview for #${ARG}"
      ;;

    cleanup)
      if [ -n "$ARG" ]; then
        if ! [[ "$ARG" =~ ^[0-9]+$ ]]; then
          echo "Invalid PR number: $ARG"
          exit 1
        fi
        rm -rf -- "pr-${ARG}"
      fi
      # Also sweep any lingering pr-<number>/ folders belonging to already-closed PRs.
      for dir in pr-*; do
        [ -d "$dir" ] || continue
        num="${dir#pr-}"
        [[ "$num" =~ ^[0-9]+$ ]] || continue
        pr_state="$(gh api "repos/${GITHUB_REPOSITORY}/pulls/${num}" --jq .state 2>/dev/null || echo "")"
        if [ "$pr_state" = "closed" ]; then
          echo "Removing stale preview folder ${dir} (PR #${num} is closed)"
          rm -rf -- "$dir"
        fi
      done
      COMMIT_MSG="Clean up closed PR previews${ARG:+ (#${ARG})}"
      ;;

    *)
      echo "Unknown mode: $MODE"
      exit 1
      ;;
  esac

  git add -A
  if git diff --cached --quiet; then
    echo "No changes to publish on gh-pages."
    exit 0
  fi

  git commit -q -m "$COMMIT_MSG"
  if git push -q origin HEAD:gh-pages 2>/dev/null; then
    echo "Successfully updated gh-pages (attempt ${attempt})."
    exit 0
  fi

  echo "Push race detected on gh-pages (attempt ${attempt}/15); retrying..."
  sleep $(( (RANDOM % 3) + 1 ))
done

echo "::error::Failed to push to gh-pages after 15 attempts."
exit 1