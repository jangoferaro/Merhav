#!/bin/sh
# Phase 5.5 staging only (its own Railway project): never starts the product server.
# As in scripts/start.sh: hand the volume to the "node" user while root, then drop root for good.
set -e
umask 077
# The whole volume (the run's output and its media), not only DATA_DIR.
VOL=/data
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$VOL" "${OUT_DIR:-/data/phase55}" "${DATA_DIR:-/data}"
  find "$VOL" \( ! -user node -o ! -group node \) -exec chown -h node:node {} +
  exec setpriv --reuid=node --regid=node --init-groups --no-new-privs \
    env HOME=/home/node ./node_modules/.bin/tsx scripts/studio-lab/phase55/staging.mts
fi
exec ./node_modules/.bin/tsx scripts/studio-lab/phase55/staging.mts
