---
status: implemented
phase: MVP
packages: [web, harness]
evidence-date: 2026-12-30
---

# Database backups

## Problem

Every account, watch and alert is on one volume in Sam's cluster. If that disk fails or the volume claim is deleted, everything is lost, and the only copy is the one Sam made by hand on 2026-12-30, which holds nobody who joins later. [`auto-deploy`](auto-deploy.md) left backups to a later spec: this one. Sam asked for it on 2026-12-30. The plan (`job-notification-app-project-plan.md`, Hosting row) leaves Postgres to the owner and names no backups.

## Scope

**In:**

- A daily copy of the whole database, stored outside the cluster, that deletes itself after 28 days.
- An email to Sam when a daily backup doesn't arrive.
- A written restore procedure that Sam has run once.
- The privacy page says where the copies are.

**Out (and where it goes instead):**

- Losing less than a day of changes (continuous archiving): not planned for the MVP.
- Redis: not planned. It holds queued work, not accounts or watches.
- The cluster's Secrets: not planned here. Sam keeps the values outside the repository.
- Encrypting the file with our own key before upload: not planned. R2 encrypts stored files with keys that Cloudflare holds. A key of our own is one more thing to lose, and without it no backup opens.
- A separate database user that can only read: a later spec. The job uses the existing password.
- The Postgres and Redis manifests: `auto-deploy` slice 5.

## Behaviour

`deploy/k8s/backup/` has its own Kustomization, which a human applies. The deploy job never applies it, so its CI rights don't grow. It holds:

- **A CronJob, `job-alerts-backup`,** every day at 09:17 UTC (02:17 in Denver in winter). Two containers run in turn and share a temporary folder:
  1. `dump` (`postgres:18-alpine`, the server's version) runs `pg_dump` in the custom format, then lists the file with `pg_restore --list`. It fails if the list has no data entry for `user` or `watch`. `pg_dump` doesn't block the site while it runs.
  2. `upload` (`rclone/rclone`, a pinned version) copies the file to the bucket as `job_alerts-<UTC date and time>.dump`, then compares the stored size with the local one. A run never overwrites an earlier file.
- **Two NetworkPolicies.** One lets the backup pod reach Postgres, cluster DNS and public IPv4 addresses on TCP 443. The other adds the backup pod to those that may connect to Postgres. Policies add up, so `network-policies.yaml` stays as it is.

Only `dump` gets the database password (Secret `data-auth`), and only `upload` gets the storage key (a new Secret, `job-alerts-backup`, that Sam creates). The logs show the file name and size, never data.

**The bucket** is a private Cloudflare R2 bucket that Sam sets up once:

- A key that can read and write objects in this bucket only.
- A lifecycle rule that deletes files after 28 days. R2 typically removes them within a further 24 hours, which keeps the 30 days that `/privacy` promises.
- A lock rule that blocks deleting or overwriting a file for its first 14 days, so a stolen key can't erase the recent copies.

**Never over the free amount.** R2 is free up to 10 GB, and Cloudflare offers no spending limit for it, so the job keeps its own. Before each upload, `upload` adds the new file's size to what the bucket already holds. Over 5 GB (5,000,000,000 bytes), it uploads nothing and fails, so new backups stop and the missing-backup email says so, instead of a bill. That leaves room for 28 files of about 178 MB each; today's is 20 KB. The daily run makes a handful of requests, against 1 million free ones a month. As a second warning, Sam sets a Cloudflare budget alert at $1, which emails but doesn't stop anything. The limit covers this job's bucket only: other use of R2 on the account counts towards the same free amount.

**Noticing a failure.** After a good upload, the job calls a private Healthchecks.io address. If no call comes for 1 day plus 3 hours, Healthchecks.io emails Sam. The call carries no data. A missing call covers every kind of failure: a failed job, a stopped cluster, a CronJob that was never applied.

**Restoring** brings back accounts that people deleted after the backup was made. The runbook says to restore the newest good file.

## Acceptance criteria

Test file: `packages/harness/src/database-backups.test.ts` (override per criterion if needed)

- **AC-1:** Given `deploy/k8s/backup/`, when its files are parsed, then the CronJob runs once a day in time zone `Etc/UTC`, with `concurrencyPolicy: Forbid`, a `startingDeadlineSeconds` of 3600, at most 2 retries, a 15-minute time limit, and memory limits on both containers; only `dump` reads `data-auth`, only `upload` reads `job-alerts-backup`; no image uses `latest`; and the main Kustomization doesn't include the folder.
- **AC-2:** Given the two NetworkPolicies, when they are parsed, then the backup pod may connect only to Postgres on TCP 5432, cluster DNS on 53 and public IPv4 on TCP 443, with the same blocked ranges as `worker-egress.yaml`; Postgres additionally admits only the backup pod, on TCP 5432; and nothing may connect to the backup pod.
- **AC-3:** Given stand-ins for `pg_dump`, `pg_restore` and `rclone`, when the scripts run, then a good dump is uploaded once under a name with its UTC time and both scripts exit 0. When `pg_dump` fails, the file is empty or unreadable, or the list has no `user` or `watch` data, then `dump` exits non-zero. When the upload fails or the stored size differs, then `upload` exits non-zero. When the bucket's total plus the new file is over 5,000,000,000 bytes, or the total can't be read, then `upload` exits non-zero and uploads nothing; at exactly 5,000,000,000 it uploads.
- **AC-4:** Given `/privacy`, when it is opened, then "Shared" says that Cloudflare also stores the backup copies, "Kept" still says up to 30 days, and the last-changed date is the day of the change. Test: `apps/web/src/app/launch-pages.test.tsx`.
- **AC-5:** Given the new privacy text is live and the bucket, its key and its two rules exist, when Sam applies the folder and starts one run by hand, then the job completes, the bucket holds one new `.dump` file of more than 0 bytes, and `https://jobs.samuelbush.me/healthz` returns 200. Manual, by Sam, with the commands below.
- **AC-6:** Given a stand-in for the web call, when the upload and its size check succeed, then the job calls the address once; when either fails, it makes no call; and when only the call fails, the job still exits 0, so a good backup isn't repeated. The address comes from the Secret and is never printed.
- **AC-7:** Given the check has had one good call, when Sam sets its period to 1 minute and its grace time to 1 minute and chooses "Ping Now!", then an email says that it is down within 10 minutes. Sam then sets them back to 1 day and 3 hours. Manual, by Sam.
- **AC-8:** Given the newest file from the bucket, when Sam restores it into an empty throwaway database on their own computer, then `pg_restore` exits 0 and the numbers of users and watches match the live ones, apart from changes made since. Manual, by Sam, with the commands below.

For AC-5 (slice 2 adds the setup steps for the bucket and the Secret to `deploy/k8s/README.md`):

```bash
kubectl apply -k deploy/k8s/backup
kubectl -n job-alerts create job --from=cronjob/job-alerts-backup backup-first
kubectl -n job-alerts wait --for=condition=complete job/backup-first --timeout=16m
kubectl -n job-alerts logs job/backup-first --all-containers
curl -sS -o /dev/null -w '%{http_code}\n' https://jobs.samuelbush.me/healthz
```

For AC-8, with the file downloaded from the R2 dashboard as `backup.dump`. The throwaway database has no network, and the last line deletes it and the file:

```bash
docker run -d --name restore-drill --network none -e POSTGRES_USER=job_alerts \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18-alpine
until docker exec restore-drill pg_isready -h 127.0.0.1 -U job_alerts; do sleep 1; done
docker exec -i restore-drill pg_restore -U job_alerts -d job_alerts --exit-on-error < backup.dump
counts='select (select count(*) from "user") as users, (select count(*) from watch) as watches'
docker exec restore-drill psql -U job_alerts -d job_alerts -c "$counts"
kubectl -n job-alerts exec deploy/postgres -- psql -U job_alerts -d job_alerts -c "$counts"
docker rm -fv restore-drill && rm backup.dump
```

## Slices

| #   | ACs                          | What ships                                                                                                                | Est. core lines |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3             | Walking skeleton: the whole job from database to bucket, with its network rules and the 5 GB limit, tested with stand-ins | 380             |
| 2   | AC-4, AC-5, AC-6, AC-7, AC-8 | The privacy text, the missing-backup email and the runbook, then the live runs                                            | 280             |

Nothing runs on the cluster until slice 2 is live, because a human applies the folder. So the privacy text is live before the first file is stored, Sam does the setup once, and there is no time when a failed backup goes unnoticed. Slice 2 has more than one intent, because each part is too thin for its own PR and the live runs need them together.

## Open questions

Sam approved the spec on 2026-12-30 with the defaults, and asked that it never goes over R2's free amount. The 5 GB limit and the budget alert were added for that, and with the plan the live run moved to slice 2 to keep slice 1 within its size.

- **Where are the backups stored?** Default: A.

  | Option                                               | Basis              | Evidence                                                                                                                                                                                                                                                                  | Source                                        |
  | ---------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
  | **A. Cloudflare R2, a private bucket (recommended)** | practice, judgment | Free up to 10 GB a month, and today's file is 20 KB. It survives losing the whole cluster, and deletes old files itself. Sam's Cloudflare account already carries the site, but R2 is off: turning it on goes through a checkout, and use over the free amount is billed. | https://developers.cloudflare.com/r2/pricing/ |
  | B. A second volume in the cluster                    | judgment           | No new service and no privacy change, but one accident with the cluster or the namespace can take the database and its backups together.                                                                                                                                  |                                               |
  | C. Keep making them by hand                          | judgment           | Nothing to build, but it depends on remembering every day, and on deleting each file within 30 days.                                                                                                                                                                      |                                               |

- **How does Sam learn that a backup is missing?** Default: A.

  | Option                                     | Basis              | Evidence                                                                                                                                       | Source                          |
  | ------------------------------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
  | **A. Healthchecks.io email (recommended)** | practice, judgment | Free for 20 jobs. It is outside the cluster, so it also notices when the whole cluster is down. It needs a new account, and gets no user data. | https://healthchecks.io/pricing |
  | B. An email from the worker                | judgment           | No new account, but it needs more code, and says nothing when the worker or the cluster is down.                                               |                                 |
  | C. Nothing, Sam looks at the bucket        | judgment           | Nothing to build, but a backup that stopped weeks ago is found on the day it is needed. After 28 days without a new file, the bucket is empty. |                                 |

- **How long is each backup kept?** Default: A.

  | Option                       | Basis          | Evidence                                                                                                                        | Source                                 |
  | ---------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
  | **A. 28 days (recommended)** | data, judgment | The longest that keeps the 30 days `/privacy` promises, with a day for R2 to delete and one to spare.                           | `apps/web/src/app/privacy/page.tsx:46` |
  | B. 7 days                    | judgment       | Deleted accounts leave the backups sooner, but damage that nobody notices for a week can't be undone. The lock would be 5 days. |                                        |

Sources for Behaviour, read on 2026-12-30: [`pg_dump`](https://www.postgresql.org/docs/18/app-pgdump.html), [CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/), [R2 lifecycle rules](https://developers.cloudflare.com/r2/buckets/object-lifecycles/), [R2 bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/), [R2 keys](https://developers.cloudflare.com/r2/api/tokens/), [R2 encryption](https://developers.cloudflare.com/r2/reference/data-security/), [Cloudflare budget alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/), [Cloudflare spending limits](https://developers.cloudflare.com/billing/understand/usage-based-billing/) (Workers and Durable Objects only).

## Dependencies

- [`auto-deploy`](auto-deploy.md): its Out item on backups points here. The deploy job doesn't apply this folder, but a merge that changes it still asks for one deploy, which changes nothing on the cluster.
- [`network-policies`](network-policies.md) and [`worker-egress`](worker-egress.md): the default deny this adds to, and the blocked ranges it copies. Neither changes.
- [`launch-pages`](launch-pages.md): the privacy page and its 30-day promise.

## Results

Live checks by Sam on the deploy of `96c9af2` (#260), times in UTC.

- **AC-5, 2026-12-31:** passed. `kubectl apply -k deploy/k8s/backup` created the ConfigMap, the CronJob and both NetworkPolicies. `backup-first` completed, and its log said `uploaded job_alerts-20261231T234406Z.dump (19714 bytes)`. Nothing said that Healthchecks.io was not told, so the call was accepted. An agent saw `/healthz` return 200 and `/privacy` with the new text at 23:44. Another agent saw through the Cloudflare API, with reads only, that the bucket held that one file, 19,714 bytes in Standard storage, with the 28-day delete rule and the 14-day lock rule on and public access off. Sam confirmed the $1 budget alert.
- **AC-7, 2027-01-01:** passed on the second try. The check went down at 00:15:10, about 2 minutes after its last call, and the email arrived in the same minute. Sam confirmed that the schedule is back at 1 day and 3 hours.
  On the first try, the schedule was shortened about 17 minutes after the last call: the check went down, but no email came. It worked after "Ping Now!", so the criterion, the runbook and its test now have that step.
- **AC-8, 2026-12-31:** passed. `pg_restore` printed no error, and the restored copy and the live database both had 2 users and 4 watches. Sam ran it on the control node with `sudo docker`, not on their own computer. The exit status wasn't noted: with `--exit-on-error`, a failure would have printed an error. The throwaway database and the downloaded file are deleted.

Asked on 2027-01-01 "Accept the practice restore as done on the control node, and close the backups spec?", Sam chose "Accept, close and merge". The card said that this also adds the "Ping Now!" step to AC-7.

Not tried: a restore away from the cluster's machines, and the runbook's live restore. The drill proves the file, not that procedure.
