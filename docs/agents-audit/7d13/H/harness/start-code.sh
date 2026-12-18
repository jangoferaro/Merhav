#!/bin/sh
# usage: start-code.sh CODEDIR MARKET PORT DATADIR
cd "$1"
mkdir -p "$4"
exec env -i PATH="$PATH" HOME="$HOME" NODE_ENV=production DATA_DIR="$4" PORT="$3" MARKET="$2" \
  BIZ_PAY_MOCK_SECRET=qa-mock-secret PUBLIC_BOOKINGS_PER_DAY=100000 AGENT_UPGRADES=manual \
  HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost \
  ./node_modules/.bin/tsx server/index.ts
