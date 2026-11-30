#!/bin/bash
# Race test for the 5-model cap in db/migrations/0001_models.sql.
# Run: PGHOST=... PGPORT=... PGUSER=... PGDATABASE=... db/tests/race.sh [rounds]   (default 30)
# Use a throwaway database that already has the migration applied. Auth comes from the usual
# libpq setup (PGPASSWORD, ~/.pgpass); no password belongs in this file.
# Each round: a fresh user at 4 rows, two psql sessions insert a 5th at once. Expect 5 rows and one 'model limit'.
rounds=${1:-30}
tmp=$(mktemp -d) || exit 2
trap 'rm -f "$tmp/e1" "$tmp/e2"; rmdir "$tmp"' EXIT
psqlq() { psql -qtA -v ON_ERROR_STOP=0 "$@"; }
ins="insert into models (id,user_id,name,extension,size_bytes,storage_key) select g,'%s','m','.stl',1,'users/%s/'||g||'.stl' from (select gen_random_uuid() g from generate_series(1,%s)) s"
bad=0
for r in $(seq 1 "$rounds"); do
  u="race-$r"
  psqlq -c "$(printf "$ins" "$u" "$u" 4)" >/dev/null
  sql="begin; select pg_sleep(0.3); $(printf "$ins" "$u" "$u" 1); select pg_sleep(0.3); commit;"
  psqlq -c "$sql" >/dev/null 2>"$tmp/e1" &
  psqlq -c "$sql" >/dev/null 2>"$tmp/e2" &
  wait
  n=$(psqlq -c "select count(*) from models where user_id='$u'")
  f=$(cat "$tmp/e1" "$tmp/e2" | grep -c "model limit")
  if [ "$n" != 5 ] || [ "$f" != 1 ]; then
    bad=$((bad + 1))
    echo "round $r: rows=$n limit_errors=$f"
  fi
done
psqlq -c "delete from models where user_id like 'race-%'" >/dev/null
if [ "$bad" = 0 ]; then
  echo "PASS: $rounds rounds, every round ended with 5 rows and one 'model limit' error"
else
  echo "FAIL: $bad of $rounds rounds wrong"
  exit 1
fi
