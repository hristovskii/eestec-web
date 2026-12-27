#!/usr/bin/env bash
# Saves the live database and every stored file: `pnpm db:backup ~/eestec-backups` (docs/LAUNCH.md).
# `--local` takes the local stack instead. The free Supabase plan makes no backups of its own (D50).
# A backup holds everybody's personal data: it never goes into this (public) repository or to CI.
set -euo pipefail
cd "$(dirname "$0")/.."
target=--remote
folder=""
for arg in "$@"; do
  if [ "$arg" = "--local" ]; then target=""; else folder="$arg"; fi
done
if [ -z "$folder" ]; then echo "Say where to save it: pnpm db:backup ~/eestec-backups" >&2; exit 1; fi

umask 077
mkdir -p "$folder"
folder=$(cd "$folder" && pwd -P)
case "$folder/" in
  "$(pwd -P)/"*) echo "Choose a folder outside the repository: it is public, and a backup holds personal data." >&2; exit 1 ;;
esac
out="$folder/$(date +%Y-%m-%d-%H%M%S)"
mkdir "$out"
supabase() { pnpm exec supabase "$@" ${target:+"$target"}; }

# Accounts included; open sessions, one-time codes and Auth's own log are not worth keeping.
skip=auth.audit_log_entries,auth.sessions,auth.refresh_tokens,auth.mfa_amr_claims,auth.mfa_challenges,auth.one_time_tokens,auth.flow_state
supabase db dump --data-only --use-copy --schema public,auth --exclude "$skip" --file "$out/data.sql"
if ! grep -q "PostgreSQL database dump complete" "$out/data.sql"; then echo "The database was not saved completely." >&2; exit 1; fi

total=0
for bucket in public-media documents memory-photos submissions cvs application-files avatars; do
  # On its own line: a list that fails must stop the backup, not count as an empty bucket.
  names=$(supabase storage ls --recursive --experimental --output-format text "ss:///$bucket/")
  listed=$(printf '%s' "$names" | grep -c '[^/]$' || true)
  if [ "$listed" -gt 0 ]; then
    mkdir -p "$out/files"
    supabase storage cp --recursive --experimental --jobs 4 "ss:///$bucket" "$out/files" >/dev/null
  fi
  saved=$(find "$out/files/$bucket" -type f 2>/dev/null | wc -l | tr -d ' ' || true)
  if [ "$saved" != "$listed" ]; then echo "$bucket: $saved of $listed files were saved. Run it again." >&2; exit 1; fi
  total=$((total + saved))
done
echo "Saved to $out: the database ($(wc -c <"$out/data.sql" | tr -d ' ') bytes) and $total files."
