#!/bin/sh
# Start the server as the unprivileged "node" user. The volume at $DATA_DIR is mounted owned by
# root, so while still root we hand over whatever node doesn't own yet (only those files, so a big
# volume doesn't slow every start), then drop root for good before running anything else.
set -e
# Files the server writes (database, media, voice) are for the server user only.
umask 077
DATA="${DATA_DIR:-/data}"
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA"
  find "$DATA" \( ! -user node -o ! -group node \) -exec chown -h node:node {} +
  exec setpriv --reuid=node --regid=node --init-groups --no-new-privs \
    env HOME=/home/node ./node_modules/.bin/tsx server/index.ts
fi
exec ./node_modules/.bin/tsx server/index.ts
