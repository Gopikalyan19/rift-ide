#!/bin/sh
# Starts Rift in the container. On hosts whose disk is wiped on every restart (Render's free plan), the workspace is
# rebuilt from GitHub each time: set WORKSPACE_REPO to your project's git URL, and GITHUB_TOKEN so `git push` works.
set -e
WS="${WORKSPACE:-/data/workspace}"
mkdir -p "$WS"

# git push / pull to GitHub with a token (fine-grained, "Contents: read and write" on your repos)
if [ -n "$GITHUB_TOKEN" ]; then
  git config --global credential.helper store
  printf 'https://x-access-token:%s@github.com\n' "$GITHUB_TOKEN" > "$HOME/.git-credentials"
  chmod 600 "$HOME/.git-credentials"
fi
[ -n "$GIT_NAME" ] && git config --global user.name "$GIT_NAME"
[ -n "$GIT_EMAIL" ] && git config --global user.email "$GIT_EMAIL"

# bring the project back: only into an empty workspace, so nothing is ever overwritten
if [ -n "$WORKSPACE_REPO" ] && [ -z "$(ls -A "$WS" 2>/dev/null)" ]; then
  echo "Cloning $WORKSPACE_REPO into the workspace…"
  git clone --quiet "$WORKSPACE_REPO" "$WS" || echo "Couldn't clone $WORKSPACE_REPO (check the URL and GITHUB_TOKEN). Starting with an empty workspace."
fi

exec node src/index.js
