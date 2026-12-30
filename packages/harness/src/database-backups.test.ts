/** docs/specs/database-backups.md: the manifests parsed; dump.sh and upload.sh run with stand-ins. */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';
import { REPO_ROOT } from './agents.ts';
import { env, removeTemps, temp } from './conflict-autofix-fixture.ts';

const K8S = 'deploy/k8s';
const BACKUP = `${K8S}/backup`;
const FIXTURES = join(REPO_ROOT, 'packages/harness/test-fixtures/database-backups');

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- parsed YAML, checked by the asserts
type Yaml = any;
const yaml = (file: string): Yaml[] =>
  parseAllDocuments(readFileSync(join(REPO_ROOT, file), 'utf8')).map((doc) => {
    expect(doc.errors, `${file} must be valid YAML`).toEqual([]);
    return doc.toJS() as Yaml;
  });

const backupFiles = () =>
  readdirSync(join(REPO_ROOT, BACKUP)).filter(
    (file) => file.endsWith('.yaml') && file !== 'kustomization.yaml',
  );
const backupDocs = () => backupFiles().flatMap((file) => yaml(`${BACKUP}/${file}`));
const kind = (docs: Yaml[], name: string) => docs.filter((doc) => doc.kind === name);
function cronJob() {
  const jobs = kind(backupDocs(), 'CronJob');
  expect(jobs).toHaveLength(1);
  const job = jobs[0].spec.jobTemplate.spec;
  return { found: jobs[0], job, pod: job.template.spec, labels: job.template.metadata.labels };
}

/** The Secrets a container can read, through its environment or a mounted volume. */
function secrets(pod: Yaml, container: Yaml) {
  const mounted = (container.volumeMounts ?? []).flatMap((mount: Yaml) => {
    const volume = pod.volumes.find((v: Yaml) => v.name === mount.name);
    const projected = volume.projected?.sources ?? [];
    return [volume.secret?.secretName, ...projected.map((s: Yaml) => s.secret?.name)];
  });
  const names = [
    ...(container.env ?? []).map((e: Yaml) => e.valueFrom?.secretKeyRef?.name),
    ...(container.envFrom ?? []).map((e: Yaml) => e.secretRef?.name),
    ...mounted,
  ];
  return [...new Set(names.filter(Boolean))];
}

/** Label selector with `matchLabels` only; an empty one matches every pod. */
function selects(selector: Yaml, labels: Record<string, string>) {
  expect(selector.matchExpressions, 'only matchLabels is read here').toBeUndefined();
  return Object.entries(selector.matchLabels ?? {}).every(([key, value]) => labels[key] === value);
}

/** Every (peer, port) pair of the rules. A rule without peers or ports would allow them all. */
function pairs(rules: Yaml[], side: 'to' | 'from') {
  return rules.flatMap((rule) => {
    expect(rule[side]?.length, `a rule without \`${side}\``).toBeGreaterThan(0);
    expect(rule.ports?.length, 'a rule without `ports`').toBeGreaterThan(0);
    return rule[side].flatMap((peer: Yaml) => {
      peer.ipBlock?.except?.sort();
      return rule.ports.map((port: Yaml) => ({ peer, port: { protocol: 'TCP', ...port } }));
    });
  });
}

const otherPods = () =>
  ['api.yaml', 'worker.yaml', 'web.yaml', 'jobs/migrate.yaml']
    .flatMap((file) => yaml(`${K8S}/${file}`))
    .flatMap((doc) => (doc.spec?.template ? [doc.spec.template.metadata.labels] : []))
    .concat({ app: 'postgres' }, { app: 'redis' });

const LIMIT = 5_000_000_000;
const DUMP_TEXT = 'PGDMP private-row@example.com';
const SIZE = DUMP_TEXT.length;
const PASSWORD = 'pg-password-value';
const KEY = 'r2-secret-key-value';
const LISTING = readFileSync(join(FIXTURES, 'pg_restore-list.txt'), 'utf8');
const total = (bytes: number) => JSON.stringify({ count: 3, bytes, sizeless: 0 });

/** A shared working directory, and stand-ins on PATH that log their calls in `state`. */
function sandbox(listing = LISTING) {
  const [work, state] = [temp(), temp()];
  writeFileSync(join(state, 'calls'), '');
  writeFileSync(join(state, 'listing'), listing);
  const run = (script: 'dump' | 'upload', over: Record<string, string> = {}) => {
    const path = join(REPO_ROOT, BACKUP, `${script}.sh`);
    expect(existsSync(path), `${BACKUP}/${script}.sh exists`).toBe(true);
    const res = spawnSync('sh', [path], {
      cwd: work,
      encoding: 'utf8',
      timeout: 20_000,
      env: {
        ...env,
        PATH: `${join(FIXTURES, 'bin')}:${env.PATH}`,
        TZ: 'XXX+07', // a local time would show up in the file name
        STATE: state,
        LISTING: join(state, 'listing'),
        DUMP_TEXT,
        SIZE_JSON: total(20_000),
        BUCKET: 'test-bucket',
        PGPASSWORD: PASSWORD,
        RCLONE_CONFIG_R2_SECRET_ACCESS_KEY: KEY,
        ...over,
      },
    });
    return { status: res.status, output: `${res.stdout}${res.stderr}` };
  };
  const calls = (start: string) =>
    readFileSync(join(state, 'calls'), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith(`${start} `));
  const copies = () => calls('rclone').filter((line) => / copyto /.test(line));
  return { state, run, calls, copies };
}

/** A sandbox where dump.sh has already written a good dump. */
function dumped() {
  const box = sandbox();
  const res = box.run('dump');
  expect(res.status, res.output).toBe(0);
  return box;
}

describe('database-backups', () => {
  afterAll(removeTemps);

  it('AC-1: the CronJob runs once a day in UTC, one run at a time, with its limits', () => {
    const { found, job, pod } = cronJob();
    const [kustomization] = yaml(`${BACKUP}/kustomization.yaml`);
    expect(found.metadata.name).toBe('job-alerts-backup');
    expect(found.metadata.namespace ?? kustomization.namespace).toBe('job-alerts');
    expect(kustomization.resources).toEqual(expect.arrayContaining(backupFiles()));
    expect(found.spec).toMatchObject({
      schedule: '17 9 * * *',
      timeZone: 'Etc/UTC',
      concurrencyPolicy: 'Forbid',
      startingDeadlineSeconds: 3600,
    });
    expect(job.backoffLimit, 'the default is 6').toBeLessThanOrEqual(2);
    expect(job.activeDeadlineSeconds).toBe(900);
    for (const container of [...pod.initContainers, ...pod.containers]) {
      expect(container.resources?.limits?.memory, `${container.name} memory limit`).toBeDefined();
    }
  });

  it('AC-1: `dump` runs before `upload`, sharing a temporary folder, on pinned images', () => {
    const { pod } = cronJob();
    expect(pod.initContainers.map((c: Yaml) => c.name)).toEqual(['dump']);
    expect(pod.containers.map((c: Yaml) => c.name)).toEqual(['upload']);
    const [dump, upload] = [pod.initContainers[0], pod.containers[0]];
    expect(dump.image).toBe('postgres:18-alpine');
    expect(upload.image).toMatch(/(^|\/)rclone\/rclone:\d+\.\d+\.\d+$/);
    const shared = pod.volumes.filter((v: Yaml) => v.emptyDir).map((v: Yaml) => v.name);
    const mounts = (c: Yaml) => c.volumeMounts.filter((m: Yaml) => shared.includes(m.name));
    const folder = mounts(dump).find((m: Yaml) =>
      mounts(upload).some((u: Yaml) => u.name === m.name && u.mountPath === m.mountPath),
    );
    expect(folder, 'one emptyDir at the same path in both').toBeDefined();
    const [kustomization] = yaml(`${BACKUP}/kustomization.yaml`);
    const generated = JSON.stringify(kustomization.configMapGenerator);
    for (const container of [dump, upload]) {
      const { workingDir, command = [], args = [] } = container;
      const started = [workingDir, ...command, ...args].join(' ');
      expect(started).toContain(folder.mountPath);
      expect(started).toContain(`${container.name}.sh`);
      expect(generated).toContain(`${container.name}.sh`);
    }
  });

  it('AC-1: each container reads only its own Secret, and the deploy never applies the folder', () => {
    const { pod } = cronJob();
    const dump = pod.initContainers.find((c: Yaml) => c.name === 'dump');
    const upload = pod.containers.find((c: Yaml) => c.name === 'upload');
    expect(secrets(pod, dump)).toEqual(['data-auth']);
    expect(secrets(pod, upload)).toEqual(['job-alerts-backup']);
    expect(dump.env).toContainEqual({
      name: 'PGPASSWORD',
      valueFrom: { secretKeyRef: { name: 'data-auth', key: 'postgres-password' } },
    });
    const [main] = yaml(`${K8S}/kustomization.yaml`);
    expect(JSON.stringify(main)).not.toContain('backup');
  });

  it('AC-2: the backup pod reaches only Postgres, DNS and public HTTPS, and nothing reaches it', () => {
    const { labels } = cronJob();
    const added = kind(backupDocs(), 'NetworkPolicy');
    expect(added.map((p) => p.metadata.name).sort()).toEqual([
      'job-alerts-backup',
      'job-alerts-postgres-backup',
    ]);
    const policy = added.find((p) => p.metadata.name === 'job-alerts-backup');
    expect([...policy.spec.policyTypes].sort()).toEqual(['Egress', 'Ingress']);
    expect(policy.spec.ingress ?? []).toEqual([]);
    expect(selects(policy.spec.podSelector, labels)).toBe(true);
    for (const other of otherPods()) {
      expect(selects(policy.spec.podSelector, other), JSON.stringify(other)).toBe(false);
    }
    const all = [
      ...added,
      ...yaml(`${K8S}/network-policies.yaml`),
      ...yaml(`${K8S}/worker-egress.yaml`),
    ];
    const onBackup = all.filter((p) => selects(p.spec.podSelector, labels));
    expect(onBackup.map((p) => p.metadata.name).sort()).toEqual([
      'default-deny',
      'job-alerts-backup',
    ]);

    const [workerEgress] = yaml(`${K8S}/worker-egress.yaml`);
    const blocked = workerEgress.spec.egress
      .flatMap((rule: Yaml) => rule.to)
      .find((peer: Yaml) => peer.ipBlock).ipBlock.except;
    const dns = {
      namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } },
      podSelector: { matchLabels: { 'k8s-app': 'kube-dns' } },
    };
    const postgres = { podSelector: { matchLabels: { app: 'postgres' } } };
    const internet = { ipBlock: { cidr: '0.0.0.0/0', except: [...blocked].sort() } };
    const egress = pairs(policy.spec.egress, 'to');
    expect(egress).toHaveLength(4);
    expect(egress).toEqual(
      expect.arrayContaining([
        { peer: postgres, port: { protocol: 'TCP', port: 5432 } },
        { peer: dns, port: { protocol: 'UDP', port: 53 } },
        { peer: dns, port: { protocol: 'TCP', port: 53 } },
        { peer: internet, port: { protocol: 'TCP', port: 443 } },
      ]),
    );
  });

  it('AC-2: Postgres additionally admits only the backup pod, on TCP 5432', () => {
    const { labels } = cronJob();
    const policy = backupDocs().find((d) => d.metadata?.name === 'job-alerts-postgres-backup');
    expect(policy.spec.podSelector).toEqual({ matchLabels: { app: 'postgres' } });
    expect(policy.spec.policyTypes).toEqual(['Ingress']);
    expect(policy.spec.egress).toBeUndefined();
    const ingress = pairs(policy.spec.ingress, 'from');
    expect(ingress).toHaveLength(1);
    expect(ingress[0].port).toEqual({ protocol: 'TCP', port: 5432 });
    expect(Object.keys(ingress[0].peer)).toEqual(['podSelector']);
    expect(selects(ingress[0].peer.podSelector, labels)).toBe(true);
    for (const other of otherPods()) {
      expect(selects(ingress[0].peer.podSelector, other), JSON.stringify(other)).toBe(false);
    }
  });

  it('AC-3: a good dump is uploaded once, under its UTC time, and only name and size are logged', () => {
    const minute = 60_000;
    const before = Math.floor(Date.now() / minute) * minute;
    const box = sandbox();
    const dump = box.run('dump');
    const upload = box.run('upload');
    expect([dump.status, upload.status], dump.output + upload.output).toEqual([0, 0]);
    expect(box.calls('pg_dump').join()).toMatch(/ (-F ?c|--format[= ]c)/);
    expect(box.copies()).toHaveLength(1);
    expect(box.copies()[0]).toContain('--immutable');
    expect(readFileSync(join(box.state, 'stored'), 'utf8')).toBe(DUMP_TEXT);

    const dest = readFileSync(join(box.state, 'dest'), 'utf8').trim();
    const [, name = '', time = ''] = /^r2:test-bucket\/(job_alerts-(.+)\.dump)$/.exec(dest) ?? [];
    const digits = time.replace(/\D/g, '');
    const [y, mo, d, h, mi, s = 0] = (/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?$/.exec(digits) ?? [])
      .slice(1)
      .map((part) => Number(part ?? 0));
    const stamp = Date.UTC(y!, mo! - 1, d, h, mi, s);
    expect(stamp, dest).toBeGreaterThanOrEqual(before);
    expect(stamp, dest).toBeLessThanOrEqual(Date.now());

    const logs = dump.output + upload.output;
    expect(upload.output).toContain(name);
    expect(upload.output).toMatch(new RegExp(`\\b${SIZE}\\b`));
    for (const hidden of ['private-row', PASSWORD, KEY]) expect(logs).not.toContain(hidden);
  });

  const without = (entry: string) => LISTING.replace(new RegExp(`^.*${entry} .*\n`, 'm'), '');
  it.each<[string, Record<string, string>, string?]>([
    ['pg_dump fails', { DUMP_FAIL: '1' }],
    ['the file is empty', { DUMP_TEXT: '' }],
    ['the file is unreadable', { RESTORE_FAIL: '1' }],
    ['there is no data for user', {}, without('TABLE DATA public user')],
    ['there is no data for watch', {}, without('TABLE DATA public watch')],
    ['user has a table but no data entry', {}, LISTING.replace('DATA public user', 'public user')],
    ['only watch_old has data', {}, LISTING.replace('DATA public watch', 'DATA public watch_old')],
  ])('AC-3: `dump` exits non-zero when %s', (_, over, listing) => {
    const box = sandbox(listing);
    const res = box.run('dump', over);
    expect(box.calls('pg_dump'), res.output).toHaveLength(1);
    expect(res.status, res.output).toBeGreaterThan(0);
  });

  it.each<[string, Record<string, string>]>([
    ['the upload fails', { COPY_FAIL: '1' }],
    ['the stored file is smaller', { STORED_OFFSET: '-1' }],
    ['the stored file is larger', { STORED_OFFSET: '1' }],
    ['the stored size cannot be read', { LSF_FAIL: '1' }],
  ])('AC-3: `upload` exits non-zero when %s', (_, over) => {
    const box = dumped();
    const res = box.run('upload', over);
    expect(box.copies(), res.output).toHaveLength(1);
    expect(res.status, res.output).toBeGreaterThan(0);
    expect(res.output).not.toContain(KEY);
  });

  it.each<[string, Record<string, string>]>([
    ['one byte over the limit', { SIZE_JSON: total(LIMIT - SIZE + 1) }],
    ['already over the limit', { SIZE_JSON: total(LIMIT + 1) }],
    ['not readable: rclone fails', { SIZE_FAIL: '1' }],
    ['not readable: no output', { SIZE_JSON: '' }],
    ['not readable: no byte count', { SIZE_JSON: '{"count":3}' }],
  ])('AC-3: nothing is uploaded when the bucket total is %s', (_, over) => {
    const box = dumped();
    const res = box.run('upload', over);
    expect(box.calls('rclone').join('\n'), res.output).toMatch(/ size .*r2:test-bucket/);
    expect(box.copies()).toEqual([]);
    expect(res.status, res.output).toBeGreaterThan(0);
  });

  it('AC-3: a file that brings the bucket to exactly 5,000,000,000 bytes is uploaded', () => {
    const box = dumped();
    const res = box.run('upload', { SIZE_JSON: total(LIMIT - SIZE) });
    expect(res.status, res.output).toBe(0);
    expect(box.copies()).toHaveLength(1);
  });
});
