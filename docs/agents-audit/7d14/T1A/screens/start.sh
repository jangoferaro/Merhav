#!/bin/sh
# usage: start.sh CODE_DIR MARKET PORT DATADIR  (local only: outbound proxy points nowhere)
cd "$1"
mkdir -p "$4"
exec env -i PATH="$PATH" HOME="$HOME" NODE_ENV=development DATA_DIR="$4" PORT="$3" MARKET="$2" \
  PUBLIC_BOOKINGS_PER_DAY=100000 PUBLIC_URL=http://localhost:$3 \
  HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost \
  ./node_modules/.bin/tsx server/index.ts
