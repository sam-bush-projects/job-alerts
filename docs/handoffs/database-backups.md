---
spec: docs/specs/database-backups.md
---

# database-backups: handoff

## Plan

Reviewed 2026-12-30 by the main session.

`H` = `packages/harness/src/database-backups.test.ts` (new, `describe('database-backups')`). No schema change, no npm dependency, no `packages/shared` change.

| AC   | Test                                     | What it asserts                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | `H`                                      | Parses `deploy/k8s/backup/*.yaml`: schedule `17 9 * * *`, `Etc/UTC`, `Forbid`, `startingDeadlineSeconds: 3600`, `backoffLimit` at most 2, `activeDeadlineSeconds: 900`, memory limits on both containers. `dump` is an init container, `upload` the main one, sharing one `emptyDir`. Secret references per container (`env`, `envFrom`, volumes). Every image has a tag and none is `latest`. The main Kustomization has no `backup` entry.                                |
| AC-2 | `H`                                      | Every (peer, port) pair, exactly. `except` equals `worker-egress.yaml`. The backup policy has both `policyTypes` and no ingress rule. Selectors match the CronJob's pod labels, not the API, worker or migrate pods.                                                                                                                                                                                                                                                        |
| AC-3 | `H` (child process, stand-ins on `PATH`) | Good run: one upload, UTC name within the test run, both exit 0. `dump` fails: `pg_dump` fails, empty file, `pg_restore` fails, no data for `user`, none for `watch`, and the near misses `TABLE public user` without `DATA` and `TABLE DATA public watch_old`. `upload` fails: copy fails, size differs, size unreadable. Limit: total unreadable or over 5,000,000,000 bytes gives no copy and non-zero; exactly 5,000,000,000 uploads. No password or key in the output. |
| AC-4 | `apps/web/src/app/launch-pages.test.tsx` | "Shared" says Cloudflare stores the backup copies, "Kept" says up to 30 days, and the visible date and `dateTime` agree and are the day of the change. Its own `describe` and `afterEach(cleanup)`.                                                                                                                                                                                                                                                                         |
| AC-5 | manual, and a text check in `H`          | The runbook holds the spec's AC-5 commands.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| AC-6 | `H` (child process)                      | A `wget` stand-in that prints its address to stderr. Good run: one call. Failed copy, wrong size or over the limit: no call. Failed call: exit 0. The address is never in the output.                                                                                                                                                                                                                                                                                       |
| AC-7 | manual, and a text check in `H`          | The runbook holds the 1 minute test and the reset to 1 day and 3 hours.                                                                                                                                                                                                                                                                                                                                                                                                     |
| AC-8 | manual, and a text check in `H`          | The runbook holds the drill commands and says to use the newest good file.                                                                                                                                                                                                                                                                                                                                                                                                  |

Invariant: the blocked private ranges are defined in `apps/worker/src/fetch/url-guard.ts` and copied in `worker-egress.yaml`; the AC-2 test keeps the new copy equal.

### Slice 1 (AC-1 to AC-3, about 380 core lines)

1. `packages/harness/test-fixtures/database-backups/`: stand-ins and a `pg_restore --list` listing (fixtures don't count towards the size), then `H`. Reuse `temp`, `env` and `removeTemps` from `conflict-autofix-fixture.ts`.
2. `deploy/k8s/backup/dump.sh`: POSIX `sh`, `set -eu`, no pipe that hides a failure. `pg_dump -Fc`, not empty, `pg_restore --list` to a file, then `TABLE DATA public user ` and `TABLE DATA public watch `.
3. `deploy/k8s/backup/upload.sh`: UTC name, the bucket's total with `rclone size --json`, the 5 GB check, `rclone copyto --immutable`, the stored size with `rclone lsf --format s` against `wc -c`, then print name and size.
4. `deploy/k8s/backup/cronjob.yaml`: `restartPolicy: Never`. `dump` gets only `PGPASSWORD`; host `postgres`, user and database `job_alerts`. `upload` overrides the image's `rclone` entrypoint and reads `job-alerts-backup` with `envFrom`, so slice 2 needs no manifest change. Plain settings (type `s3`, provider `Cloudflare`, no bucket check) are `env`. Label `app.kubernetes.io/component: backup`.
5. `deploy/k8s/backup/network-policies.yaml` (`job-alerts-backup`, `job-alerts-postgres-backup`) and `kustomization.yaml` (with a `configMapGenerator` for the scripts, name hash off).
6. `packages/harness/AGENTS.md`, this file. No runbook yet: `deploy/k8s/README.md` changes in slice 2, with the live run.

### Slice 2 (AC-4 to AC-8, about 280 core lines)

1. The AC-4 test, a `wget` stand-in, and the AC-5 to AC-8 tests.
2. `apps/web/src/app/privacy/page.tsx`: the "Shared" sentence and the date.
3. `upload.sh`: after the size check, one quiet `wget` with a timeout to `HEALTHCHECK_URL`, output discarded. If it fails or the address isn't set, print a line without the address and exit 0.
4. `deploy/k8s/README.md`: a "Backups" section, in this order: approve the deploy, check `/privacy` shows the new text, turn on R2, set the $1 budget alert, create the bucket, 28-day lifecycle rule, 14-day lock rule and key, create the Healthchecks.io check, create the Secret from a file outside the repository, the AC-5 commands, the AC-7 test, and "Restore". Say that a later change to this folder needs `kubectl apply -k` by hand. Correct the "Network policies" introduction, which says a backup job has no network, and its undo step (see Risks).
5. `docs/setup.md` rows (R2 and budget alert, bucket, Healthchecks.io, Secret, applying the folder, pending AC-5, AC-7 and AC-8), `packages/harness/AGENTS.md`, this file.

### Answers to the plan's questions

- **The key in Secret `data-auth`:** `postgres-password`. It is in the manifests that run on the cluster (first deploy, `POSTGRES_PASSWORD` from `secretKeyRef`), not a guess.
- **Restoring into the live cluster:** yes, short steps after the drill, marked "not tried yet": stop the API and worker, restore into a new database, swap the names, start them again.
- **The image:** `rclone/rclone:1.76.1` (on Docker Hub since 2026-12-09, checked 2026-12-30). Remote settings come from `RCLONE_CONFIG_R2_*` variables.

### Risks

- **Undoing the network policies could cut off the database.** `job-alerts-postgres-backup` also selects the Postgres pod. With `network-policies.yaml` deleted, only the backup pod could reach Postgres. The runbook's undo must delete `job-alerts-postgres-backup` first.
- Stand-ins can't prove the real images, key, lock rule or the `wget` in the rclone image. AC-5 and AC-7 do.
- `pg_restore --list` shows a data entry for an empty table too. AC-8's counts cover that.
- `deploy/` needs `/security-review`. The slices change `packages/harness/`, so check `open-pr` step 6 before queueing.
- `AGENTS.md` is close to its size limit; the plan doesn't change it.

Size signs: slice 2 has more than one intent (privacy text, alert, runbook). It stays: each part is thin, and the live runs need them together.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | in review   | claude/backup-job-1798655381 |     |
| 2   | not started |                              |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 2 of docs/specs/database-backups.md`, in a new session, after slice 1's pull request has merged.

Now: branch claude/backup-job-1798655381, uncommitted none, last `pnpm check` passed, next action: merge slice 1's pull request.

Read: the spec, this file, `deploy/k8s/backup/`, `packages/harness/src/database-backups.test.ts`, `deploy/k8s/README.md`, `docs/setup.md`.

Lessons:

- In the cloud, `node` is version 22. Install Node 26 from nodejs.org and put it first on `PATH`.
- The Secret `job-alerts-backup` holds `BUCKET`, `RCLONE_CONFIG_R2_ENDPOINT`, `RCLONE_CONFIG_R2_ACCESS_KEY_ID` and `RCLONE_CONFIG_R2_SECRET_ACCESS_KEY`. The bucket and the Secret must exist before the first run.
- Checked by hand on 2026-12-30: `kustomize build deploy/k8s/backup` (5.8.0) renders, and `upload.sh` works with the real rclone 1.76.1 against a local folder (a good upload, over the limit, a missing bucket). To repeat it, set `RCLONE_CONFIG_R2_TYPE=alias` and `RCLONE_CONFIG_R2_REMOTE` to a folder.
- rclone prints a notice that it has no config file. It is harmless; the runbook should say so.
- Not proved until AC-5: `rclone size` on an empty R2 bucket, and busybox `sh` in the real images.
