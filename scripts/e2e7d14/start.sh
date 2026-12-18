#!/bin/sh
# 7D.14-T5: run the real app locally for browser tests. No keys, outbound HTTP(S) to a dead proxy, mock payment provider.
# usage: scripts/e2e7d14/start.sh MARKET PORT DATADIR   (needs `npx vite build` first: serves dist/ in production mode)
cd "$(dirname "$0")/../.."
mkdir -p "$3"
exec env -i PATH="$PATH" HOME="$HOME" NODE_ENV=production DATA_DIR="$3" PORT="$2" MARKET="$1" \
  BIZ_PAY_MOCK_SECRET=e2e-mock-secret ADMIN_EMAILS=admin-e2e-he@example.com,admin-e2e-it@example.com PUBLIC_BOOKINGS_PER_DAY=100000 PUBLIC_URL=http://localhost:$2 \
  HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost \
  ./node_modules/.bin/tsx server/index.ts
