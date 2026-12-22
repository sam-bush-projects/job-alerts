import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';
import { REPO_ROOT } from './agents.ts';

const APPS = ['api', 'worker'];
const IMAGE = 'ghcr.io/sam-bush-projects/job-alerts-';
const EXAMPLE_ENV = 'deploy/k8s/secret.example.env';
const IMAGES = '.github/workflows/images.yml';
const MATRIX = /\$\{\{\s*matrix\.target\s*\}\}/g;

const read = (file: string) => readFileSync(join(REPO_ROOT, file), 'utf8');
const lines = (file: string) =>
  read(file)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
const yaml = (file: string): unknown[] =>
  parseAllDocuments(read(file)).map((doc) => {
    expect(doc.errors, `${file} must be valid YAML`).toEqual([]);
    return doc.toJS() as unknown;
  });
type Obj = Record<string, unknown> | undefined;
const at = (value: unknown, path: string) =>
  path.split('.').reduce((node, key) => (node as Obj)?.[key], value);
const map = (value: unknown, path: string) => (at(value, path) ?? {}) as Record<string, unknown>;
const list = (value: unknown, path: string) => (at(value, path) ?? []) as unknown[];

/** Each Dockerfile stage, with the instructions inherited from the local stage it builds FROM. */
function dockerStages() {
  const stages: Record<string, { own: string[]; all: string[] }> = {};
  let stage = { own: [] as string[], all: [] as string[] };
  for (const line of lines('Dockerfile').join('\n').replace(/\\\n/g, ' ').split('\n')) {
    const from = /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (from) {
      stage = { own: [], all: [...(stages[from[1] ?? '']?.all ?? [])] };
      stages[from[2] ?? from[1] ?? ''] = stage;
    } else for (const instructions of [stage.own, stage.all]) instructions.push(line);
  }
  return stages;
}

const argsOf = (instructions: string[], name: string) =>
  instructions.flatMap((line) => new RegExp(`^(?:${name})\\s+(.*)$`, 'i').exec(line)?.[1] ?? []);

/** Docker's rule: patterns are relative to the context root and the last match wins. */
function isIgnored(path: string) {
  const tokens: Record<string, string> = { '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*' };
  const last = lines('.dockerignore').findLast((line) => {
    const glob = line.replace(/^!?\/?|\/$/g, '').replace(/[.+^${}()|\\]/g, '\\$&');
    const source = glob.replace(/\*\*\/|\*\*|\*|\?/g, (token) => tokens[token] ?? '[^/]');
    return new RegExp(`^${source}(?:/.*)?$`).test(path);
  });
  return last !== undefined && !last.startsWith('!');
}

const stepsUsing = (job: unknown, action: string) =>
  list(job, 'steps').filter((step) => String(at(step, 'uses')).startsWith(`${action}@`));
/** A build step input, expanded over the job's target matrix. */
function inputs(job: unknown, key: string) {
  const targets = (at(job, 'strategy.matrix.target') ?? ['']) as string[];
  return stepsUsing(job, 'docker/build-push-action')
    .map((step) => String(at(step, `with.${key}`) ?? ''))
    .flatMap((raw) => targets.flatMap((target) => raw.replace(MATRIX, target).split(/[\n,]/)))
    .flatMap((value) => value.trim() || [])
    .sort();
}

const objectsIn = (value: unknown): object[] =>
  typeof value === 'object' && value !== null
    ? [value, ...Object.values(value).flatMap(objectsIn)]
    : [];

describe('kubernetes-deploy', () => {
  it('AC-2: api and worker stages run node src/main.ts as uid 10001 and ship no env file', () => {
    const stages = dockerStages();
    for (const app of APPS) {
      const { own = [], all = [] } = stages[app] ?? {};
      expect(argsOf(own, 'USER').at(-1), `${app} USER`).toMatch(/^10001(:\d+)?$/);
      const cmd = argsOf(all, 'CMD').at(-1) ?? 'null';
      expect(JSON.parse(cmd), `${app} CMD`).toEqual(['node', 'src/main.ts']);
      expect(argsOf(all, 'WORKDIR').at(-1), `${app} WORKDIR`).toBe(`/app/apps/${app}`);
    }
    for (const run of argsOf(lines('Dockerfile'), 'RUN')) {
      expect(run).not.toMatch(/\bpnpm\b[^&|;]*\sdeploy\b/);
    }
    const owned = Object.values(stages).flatMap((stage) => stage.own);
    const copies = argsOf(owned, 'COPY|ADD');
    expect(copies.length).toBeGreaterThan(0);
    for (const args of copies) {
      const operands = args.replace(/^(--\S+\s+)+/, '');
      const ops: string[] = operands[0] === '[' ? JSON.parse(operands) : operands.split(/\s+/);
      for (const file of ops.slice(0, -1).map((source) => basename(source))) {
        if (file !== '.env.example') expect(file).not.toMatch(/^\.env($|[.*?[])/);
      }
    }
    for (const file of ['.env', '.env.local', '.env.production']) {
      for (const dir of ['', 'apps/api/', 'apps/worker/', 'packages/db/']) {
        expect(isIgnored(dir + file), `${dir}${file} must be ignored`).toBe(true);
      }
    }
    expect(isIgnored('.env.example'), '.env.example is re-included').toBe(false);
  });

  it('AC-3: worker.yaml is a 2-replica Deployment, spread by node, using the Secret', () => {
    const docs = yaml('deploy/k8s/worker.yaml');
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: { namespace: 'job-alerts' },
      spec: { replicas: 2 },
    });
    const template = at(docs[0], 'spec.template');
    const labels = map(template, 'metadata.labels');
    const anti = at(template, 'spec.affinity.podAntiAffinity');
    const preferred = list(anti, 'preferredDuringSchedulingIgnoredDuringExecution');
    const spreads = preferred.some((preference) => {
      const term = at(preference, 'podAffinityTerm');
      const wanted = Object.entries(map(term, 'labelSelector.matchLabels'));
      return (
        at(term, 'topologyKey') === 'kubernetes.io/hostname' &&
        wanted.length > 0 &&
        wanted.every(([key, value]) => labels[key] === value)
      );
    });
    expect(spreads, 'preferred anti-affinity on hostname selects the worker pods').toBe(true);
    const [container, ...others] = list(template, 'spec.containers');
    expect(others).toEqual([]);
    const secrets = list(container, 'envFrom').map((source) => at(source, 'secretRef.name'));
    expect(secrets).toContain('job-alerts');
    expect(at(container, 'image')).toMatch(new RegExp(`^${IMAGE}worker(?:[:@].+)?$`));
    for (const amount of ['requests.cpu', 'requests.memory', 'limits.cpu', 'limits.memory']) {
      expect(at(container, `resources.${amount}`), amount).toBeTruthy();
    }
  });

  it('AC-6: the example env lists every variable with placeholders; no Secret data is committed', () => {
    // env.ts is read as text: harness may not import apps.
    const schema = APPS.flatMap((app) => [
      ...read(`apps/${app}/src/env.ts`).matchAll(/^ {2}([A-Z][A-Z0-9_]*):/gm),
    ]).map((match) => match[1] ?? '');
    // Guards the extraction: a change in env.ts layout must not empty the comparison.
    const known = ['DATABASE_URL', 'REDIS_URL', 'RESEND_API_KEY', 'HOST', 'PORT'];
    expect(schema).toEqual(expect.arrayContaining(known));
    const keys = lines(EXAMPLE_ENV).map((line) => {
      const [, key = '', value = ''] = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line) ?? [];
      expect(key, `${EXAMPLE_ENV}: every line must be KEY=value`).not.toBe('');
      const allowed =
        key === 'LOG_LEVEL'
          ? /^(fatal|error|warn|info|debug|trace|silent)$/
          : key === 'RESEND_API_KEY'
            ? /^re_placeholder/
            : /placeholder|example|change-me/i;
      // Names the key only, so a real value pasted here isn't echoed to CI logs.
      expect(allowed.test(value), `${key} is a placeholder`).toBe(true);
      return key;
    });
    // HOST and PORT are set in the API manifest, not in the Secret.
    const expected = new Set(schema.filter((key) => key !== 'HOST' && key !== 'PORT'));
    expect(keys.sort()).toEqual([...expected].sort());
    const manifests = readdirSync(join(REPO_ROOT, 'deploy'), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(ya?ml|json)$/.test(file))
      .map((file) => join('deploy', file));
    expect(manifests.length).toBeGreaterThan(0);
    for (const file of manifests) {
      for (const object of yaml(file).flatMap(objectsIn)) {
        expect(object, `${file} must not generate a Secret`).not.toHaveProperty('secretGenerator');
        if ('kind' in object && object.kind === 'Secret') {
          expect(Object.keys(object), file).not.toContain('data');
          expect(Object.keys(object), file).not.toContain('stringData');
        }
      }
    }
  });

  it('AC-8: images.yml has the three triggers, checkout v7+ and one job that can write', () => {
    const [parsed] = yaml(IMAGES);
    expect(Object.keys(map(parsed, 'on')).sort()).toEqual(['merge_group', 'pull_request', 'push']);
    expect(at(parsed, 'on.push.branches')).toEqual(['main']);
    const jobs = Object.entries(map(parsed, 'jobs'));
    expect(jobs.map(([name]) => name)).toEqual(expect.arrayContaining(['build', 'publish']));
    for (const [name, job] of jobs) {
      const checkouts = stepsUsing(job, 'actions/checkout').map((step) => String(at(step, 'uses')));
      expect(checkouts.length, `${name} checks out the repo`).toBeGreaterThan(0);
      for (const uses of checkouts) {
        expect(Number(/@v(\d+)/.exec(uses)?.[1]), uses).toBeGreaterThanOrEqual(7);
      }
    }
    const writes = (job: unknown) =>
      at(job, 'permissions') === 'write-all' || at(job, 'permissions.packages') === 'write';
    expect(writes(parsed)).toBe(false);
    expect(jobs.filter(([, job]) => writes(job)).map(([name]) => name)).toEqual(['publish']);
  });

  it('AC-8: build pushes nothing; publish pushes both SHA and main tags only on main', () => {
    const { build, publish } = map(yaml(IMAGES)[0], 'jobs');
    const buildIf = String(at(build, 'if') ?? "github.event_name != 'push'");
    if (!/github\.event_name\s*!=\s*'push'/.test(buildIf)) {
      expect(buildIf).toMatch(/^(?=.*pull_request)(?=.*merge_group)/s);
    }
    expect(inputs(build, 'target')).toEqual(APPS);
    expect(inputs(build, 'push').filter((push) => push !== 'false')).toEqual([]);
    expect(inputs(build, 'outputs').join()).not.toMatch(/registry|push=true/);
    const runs = list(build, 'steps').map((step) => at(step, 'run'));
    expect(runs.join('\n')).not.toMatch(/docker push|--push\b/);
    expect(at(publish, 'if'), 'publish has an if condition').toMatch(
      /github\.event_name\s*==\s*'push'|github\.ref\s*==\s*'refs\/heads\/main'/,
    );
    expect(at(publish, 'if')).not.toContain('||');
    // A skipped `needs` job would skip publish too.
    if ([at(publish, 'needs')].flat().includes('build')) expect(at(build, 'if')).toBeUndefined();
    expect(inputs(publish, 'target')).toEqual(APPS);
    expect(new Set(inputs(publish, 'push'))).toEqual(new Set(['true']));
    const names = APPS.flatMap((app) => [`${app}:\${{ github.sha }}`, `${app}:main`]);
    const tags = names.map((name) => IMAGE + name);
    expect(inputs(publish, 'tags')).toEqual(tags.sort());
  });
});
