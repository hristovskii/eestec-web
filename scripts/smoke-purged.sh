#!/usr/bin/env bash
# The site after the launch purge (M23): removes the sample content from the LOCAL stack, then builds and opens the pages
# as `pnpm smoke:supabase` does. A site without its first event, sponsor or member must still work. Afterwards: `pnpm db:reset`.
set -euo pipefail
docker exec -i supabase_db_eestec-lc-skopje psql -U postgres -q <scripts/purge-seed.sql >/dev/null
SMOKE_PURGED=1 bash scripts/smoke-supabase.sh
