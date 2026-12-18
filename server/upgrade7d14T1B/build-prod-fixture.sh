#!/bin/sh
# 7D.14 T1B: build the dummy production databases (he + it) with the production code, d6903c8.
# usage: build-prod-fixture.sh <outDir> [prodCommit]
# Creates a detached worktree of the production commit under <outDir>/prod (its own node_modules link),
# then seeds <outDir>/he/platform.db and <outDir>/it/platform.db. Dummy data only, no keys, and every
# outbound HTTP(S) request goes to a dead proxy (127.0.0.1:9), so nothing leaves the machine.
set -eu
OUT=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
COMMIT=${2:-d6903c8}
REPO=$(cd "$(dirname "$0")/../.." && pwd)
SEED="$REPO/server/upgrade7d14T1B/seedProd.mts"
mkdir -p "$OUT"
if [ ! -d "$OUT/prod" ]; then
  git -C "$REPO" worktree add --detach "$OUT/prod" "$COMMIT" >/dev/null
fi
[ -e "$OUT/prod/node_modules" ] || ln -s "$(readlink -f "$REPO/node_modules")" "$OUT/prod/node_modules"
for M in he it; do
  rm -rf "$OUT/$M"; mkdir -p "$OUT/$M"
  (cd "$OUT/prod" && env -i PATH="$PATH" HOME="$HOME" VITEST=1 NODE_ENV=test MARKET=$M DATA_DIR="$OUT/$M" \
    HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost \
    ./node_modules/.bin/tsx "$SEED" "$OUT/prod" $M "$OUT/$M/manifest.json")
done
echo "fixture: $OUT/he/platform.db $OUT/it/platform.db"
