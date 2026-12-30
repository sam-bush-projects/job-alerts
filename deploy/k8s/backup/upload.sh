#!/bin/sh
# Copies backup.dump to the bucket, unless that would take the bucket over the limit.
set -eu
: "${BUCKET:?}" # empty, "r2:" would mean the whole account

# R2 is free up to 10 GB and has no spending limit, so the job keeps its own (bytes, inclusive).
limit=5000000000
size=$(($(wc -c < backup.dump))) # the arithmetic drops any padding from wc

total=$(rclone size --json "r2:$BUCKET")
used=$(printf '%s\n' "$total" | sed -n 's/.*"bytes":\([0-9][0-9]*\)[,}].*/\1/p')
case $used in
  '' | *[!0-9]*) echo 'upload: cannot read the bucket total, nothing uploaded' >&2; exit 1 ;;
esac
if [ $((used + size)) -gt "$limit" ]; then
  echo "upload: $used bytes stored plus $size is over $limit, nothing uploaded" >&2
  exit 1
fi

name=job_alerts-$(date -u +%Y%m%dT%H%M%SZ).dump
rclone copyto --immutable backup.dump "r2:$BUCKET/$name"
stored=$(rclone lsf --format s "r2:$BUCKET/$name")
[ "$stored" = "$size" ] ||
  { echo "upload: $name has $stored bytes in the bucket, expected $size" >&2; exit 1; }
echo "uploaded $name ($size bytes)"

# Tells Healthchecks.io, which emails when this call stops coming. A failed call must not fail the
# job, or a good backup would run again. The address is private, so wget's output is discarded.
if [ -z "${HEALTHCHECK_URL:-}" ] ||
  ! wget -q -T 10 -O /dev/null "$HEALTHCHECK_URL" >/dev/null 2>&1; then
  echo 'upload: Healthchecks.io was not told: HEALTHCHECK_URL is not set, or the call failed' >&2
fi
