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

Added at the start of slice 2, 2026-12-30 (from slice 1's review and the vendors' docs, read that day):

- Two more tests in `H`, for behaviour that slice 1 shipped. AC-1: `upload`'s plain settings are exactly `RCLONE_CONFIG_R2_TYPE=s3`, `_PROVIDER=Cloudflare`, `_REGION=auto` and `_NO_CHECK_BUCKET=true`. AC-3: with an empty or unset `BUCKET`, `upload` exits non-zero and never calls `rclone`. These pass from the start.
- The fifth value in Secret `job-alerts-backup` is `HEALTHCHECK_URL`, the check's ping address.
- R2: the free amount covers Standard storage only, so the bucket's default storage class is **Standard**. Menus: Storage & databases > R2 > Overview; the bucket's **Settings** tab holds **Object lifecycle rules** and **Bucket lock rules**; API Tokens > **Manage** > **Create Account API token**, **Object Read & Write**, **Apply to specific buckets only**. Keep the default rule that ends unfinished uploads after 7 days. The endpoint is `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.
- Budget alert: Manage Account > Billing > Billable Usage > **Create budget alert**. It covers the whole account's usage-based spend.
- Healthchecks.io: a simple schedule with **Period** and **Grace Time**; both can be 1 minute. The free plan is enough.
- The runbook text checks look for commands and values, not for prose.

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

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/backup-job-1798655381 | #258 |
| 2   | in review | claude/project-thread-fwkp0r |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built. Start line: `Record the live runs of docs/specs/database-backups.md`, once Sam has done them.

Now: branch claude/project-thread-fwkp0r, uncommitted none, last `pnpm check` passed, next action: merge slice 2's pull request, give Sam the setup steps, then mark slice 2 merged, record AC-5, AC-7 and AC-8 in the spec, set it to `implemented` and delete this file.

Read: the spec, `deploy/k8s/README.md` (Backups), the `database-backups` rows in `docs/setup.md`.

Lessons:

- Slice 2's pull request changes `packages/harness/`, so Sam must ask before it is queued.
- Sam does the runbook's Backups steps in order, and applies `deploy/k8s/backup` only when `/privacy` shows the new text and the bucket and the Secret exist.
- In the cloud, `node` is version 22. Install Node 26 with nvm (`docs/setup.md`, Machines and sessions).
- Checked by hand on 2026-12-30: `kustomize build deploy/k8s/backup` (5.8.0) renders, and `upload.sh` works with the real rclone 1.76.1 against a local folder. To repeat it, set `RCLONE_CONFIG_R2_TYPE=alias` and `RCLONE_CONFIG_R2_REMOTE` to a folder.
- Not proved until AC-5: `rclone size` on an empty R2 bucket, busybox `sh` and `wget` in the real images.
- The runbook's live restore has not been tried. The drill (AC-8) proves only the file.
