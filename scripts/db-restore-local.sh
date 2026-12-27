#!/usr/bin/env bash
# Loads a backup into the LOCAL stack, replacing what is in it: `pnpm db:restore-local ~/eestec-backups/2027-01-15-090000`.
# Shows that a backup is good, and is the rehearsal of a real restore (docs/LAUNCH.md). Afterwards: `pnpm db:reset`.
set -euo pipefail
cd "$(dirname "$0")/.."
from="${1:-}"
if [ ! -f "$from/data.sql" ]; then echo "There is no data.sql in '$from'." >&2; exit 1; fi
from=$(cd "$from" && pwd -P)
sql() { docker exec -i supabase_db_eestec-lc-skopje psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }

pnpm exec supabase db reset --no-seed >/dev/null
# In one transaction: all of it or nothing. The file switches triggers off for itself.
{ echo "begin;"; cat "$from/data.sql"; echo "commit;"; } | sql >/dev/null
if [ -d "$from/files" ]; then
  for bucket in "$from"/files/*/; do
    # The folder's own name becomes the bucket: "ss:///<bucket>" would add a second level.
    pnpm exec supabase storage cp --recursive --experimental --jobs 4 "${bucket%/}" "ss:///" >/dev/null
  done
fi
sql -tA -c "select 'Restored: ' || (select count(*) from auth.users) || ' accounts, ' || (select count(*) from public.events) || ' events, '
  || (select count(*) from public.media) || ' media rows, ' || (select count(*) from storage.objects) || ' files.'"
