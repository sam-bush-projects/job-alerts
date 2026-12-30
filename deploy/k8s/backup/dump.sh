#!/bin/sh
# Writes backup.dump in the working directory and fails unless it holds the accounts and watches.
set -eu

pg_dump -h postgres -U job_alerts -d job_alerts -Fc -f backup.dump
[ -s backup.dump ] || { echo 'dump: the file is empty' >&2; exit 1; }

# To a file, not a pipe: a pipe would hide a failure of pg_restore.
pg_restore --list -f backup.list backup.dump
for table in user watch; do
  grep -q " TABLE DATA public $table " backup.list ||
    { echo "dump: no data entry for $table" >&2; exit 1; }
done
