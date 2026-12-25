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

/** Every label the selector asks for is on the pod, and it asks for at least one. */
function selects(selector: unknown, template: unknown) {
  const wanted = Object.entries((selector ?? {}) as object);
  const labels = map(template, 'metadata.labels');
  return wanted.length > 0 && wanted.every(([key, value]) => labels[key] === value);
}

function expectSpreadByNode(template: unknown) {
  const anti = at(template, 'spec.affinity.podAntiAffinity');
  const spreads = list(anti, 'preferredDuringSchedulingIgnoredDuringExecution').some((item) => {
    const term = at(item, 'podAffinityTerm');
    return (
      at(term, 'topologyKey') === 'kubernetes.io/hostname' &&
      selects(at(term, 'labelSelector.matchLabels'), template)
    );
  });
  expect(spreads, 'preferred anti-affinity on hostname selects its own pods').toBe(true);
}

/** The manifest of one kind in an app's file. */
function manifest(kind: string, app = 'api') {
  const found = yaml(`deploy/k8s/${app}.yaml`).filter((doc) => at(doc, 'kind') === kind);
  expect(found, `${app}.yaml holds one ${kind}`).toHaveLength(1);
  expect(at(found[0], 'metadata.namespace'), `${kind} namespace`).toBe('job-alerts');
  return found[0];
}

function containerOf(app = 'api') {
  const containers = list(manifest('Deployment', app), 'spec.template.spec.containers');
  expect(containers).toHaveLength(1);
  return containers[0];
}

/** A probe or Service may name the port instead of numbering it. */
const portNumber = (container: unknown, port: unknown) =>
  at(
    list(container, 'ports').find((item) => at(item, 'name') === port),
    'containerPort',
  ) ?? port;

function budgets() {
  return readdirSync(join(REPO_ROOT, 'deploy/k8s'), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.ya?ml$/.test(file))
    .flatMap((file) => yaml(join('deploy/k8s', file)))
    .filter((doc) => at(doc, 'kind') === 'PodDisruptionBudget');
}

function expectOneBudget(app: string) {
  const template = at(manifest('Deployment', app), 'spec.template');
  const own = budgets().filter((doc) => selects(at(doc, 'spec.selector.matchLabels'), template));
  expect(own, `one budget selects the ${app} pods`).toHaveLength(1);
  expect(own[0]).toMatchObject({
    apiVersion: 'policy/v1',
    metadata: { namespace: 'job-alerts' },
    spec: { minAvailable: 1 },
  });
}

/** No stage copies an env file, and those in the given directories never enter the context. */
function expectNoEnvFiles(dirs: string[]) {
  const owned = Object.values(dockerStages()).flatMap((stage) => stage.own);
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
    for (const dir of dirs) {
      expect(isIgnored(dir + file), `${dir}${file} must be ignored`).toBe(true);
    }
  }
}

const envValue = (container: unknown, name: string) =>
  at(
    list(container, 'env').find((item) => at(item, 'name') === name),
    'value',
  );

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
    expectNoEnvFiles(['', 'apps/api/', 'apps/worker/', 'packages/db/']);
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
    expectSpreadByNode(template);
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
    // HOST, PORT and TRUST_PROXY are set in the API manifest, not in the Secret.
    const inManifest = ['HOST', 'PORT', 'TRUST_PROXY'];
    const expected = new Set(schema.filter((key) => !inManifest.includes(key)));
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
    expect(inputs(build, 'target')).toEqual(expect.arrayContaining(APPS));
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
    expect(inputs(publish, 'target')).toEqual(expect.arrayContaining(APPS));
    expect(new Set(inputs(publish, 'push'))).toEqual(new Set(['true']));
    const names = APPS.flatMap((app) => [`${app}:\${{ github.sha }}`, `${app}:main`]);
    const tags = names.map((name) => IMAGE + name);
    expect(inputs(publish, 'tags')).toEqual(expect.arrayContaining(tags));
  });

  it('AC-4: api.yaml is a probed 2-replica Deployment behind a Service and an Ingress', () => {
    expect(at(yaml('deploy/k8s/kustomization.yaml')[0], 'resources')).toContain('api.yaml');
    const deployment = manifest('Deployment');
    const labels = { 'app.kubernetes.io/name': 'job-alerts', 'app.kubernetes.io/component': 'api' };
    expect(deployment).toMatchObject({
      apiVersion: 'apps/v1',
      metadata: { name: 'job-alerts-api', labels },
      spec: { replicas: 2, template: { metadata: { labels } } },
    });
    const template = at(deployment, 'spec.template');
    expectSpreadByNode(template);
    const container = containerOf();
    expect(at(container, 'image')).toMatch(new RegExp(`^${IMAGE}api(?:[:@].+)?$`));
    const secrets = list(container, 'envFrom').map((source) => at(source, 'secretRef.name'));
    expect(secrets).toContain('job-alerts');
    expect(envValue(container, 'HOST')).toBe('0.0.0.0');
    expect(envValue(container, 'PORT')).toBe('3001');
    for (const probe of ['readinessProbe', 'livenessProbe']) {
      expect(at(container, `${probe}.httpGet.path`), probe).toBe('/healthz');
      const port = at(container, `${probe}.httpGet.port`);
      expect(portNumber(container, port), probe).toBe(3001);
    }
    const service = manifest('Service');
    expect(selects(at(service, 'spec.selector'), template), 'Service selects the pods').toBe(true);
    const [port] = list(service, 'spec.ports');
    expect(at(port, 'port')).toBe(80);
    expect(portNumber(container, at(port, 'targetPort'))).toBe(3001);
    const rules = list(manifest('Ingress'), 'spec.rules');
    expect(rules.map((rule) => at(rule, 'host'))).toEqual(['jobs.samuelbush.me']);
    // `/` goes to web (watch-dashboard AC-22).
    const path = list(rules[0], 'http.paths').find((item) => at(item, 'path') === '/healthz');
    expect(at(path, 'backend.service.name')).toBe(at(service, 'metadata.name'));
    const backendPort = at(path, 'backend.service.port');
    expect([80, at(port, 'name')]).toContain(at(backendPort, 'number') ?? at(backendPort, 'name'));
  });

  it('AC-5: the worker and API each have one PodDisruptionBudget with minAvailable 1', () => {
    expect(at(yaml('deploy/k8s/kustomization.yaml')[0], 'resources')).toContain('pdb.yaml');
    for (const app of APPS) expectOneBudget(app);
  });

  it('AC-11: api.yaml trusts X-Forwarded-For from the private ranges only', () => {
    expect(envValue(containerOf(), 'TRUST_PROXY')).toBe('10.0.0.0/8,172.16.0.0/12,192.168.0.0/16');
  });

  it('AC-7: the migration Job runs migrate.ts from the worker image, outside the Kustomization', () => {
    const docs = yaml('deploy/k8s/jobs/migrate.yaml');
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({
      apiVersion: 'batch/v1',
      kind: 'Job',
      metadata: { name: 'job-alerts-migrate', namespace: 'job-alerts' },
      spec: { template: { spec: { restartPolicy: 'Never' } } },
    });
    const [container, ...others] = list(docs[0], 'spec.template.spec.containers');
    expect(others).toEqual([]);
    expect(at(container, 'image')).toMatch(new RegExp(`^${IMAGE}worker(?:[:@].+)?$`));
    // The image's WORKDIR is /app/apps/worker; the script path is relative to /app.
    expect(at(container, 'workingDir')).toBe('/app');
    expect(at(container, 'command')).toEqual(['node', 'packages/db/src/bin/migrate.ts']);
    expect(at(container, 'args')).toBeUndefined();
    const secrets = list(container, 'envFrom').map((source) => at(source, 'secretRef.name'));
    expect(secrets).toContain('job-alerts');
    const resources = list(yaml('deploy/k8s/kustomization.yaml')[0], 'resources');
    expect(resources.filter((entry) => /(^|\/)jobs(\/|$)/.test(String(entry)))).toEqual([]);
  });

  // Supports the manual AC-9 and AC-10: it proves only that the procedure is written down.
  it('AC-9: README.md writes down the AC-9 and AC-10 runbook commands (text check only)', () => {
    const readme = read('deploy/k8s/README.md');
    for (const command of [
      'kubectl apply -k deploy/k8s',
      'kubectl apply -f deploy/k8s/jobs/migrate.yaml',
      '/healthz',
      'pnpm watch:add',
      'kubectl -n job-alerts logs deploy/job-alerts-worker',
    ]) {
      expect(readme).toContain(command);
    }
  });
});

describe('watch-dashboard', () => {
  const TARGETS = ['api', 'web', 'worker'];

  it('AC-20: the web stage runs as uid 10001, copies no env file and serves the build', () => {
    const { own = [], all = [] } = dockerStages()['web'] ?? {};
    expect(argsOf(own, 'USER').at(-1), 'web USER').toMatch(/^10001(:\d+)?$/);
    expectNoEnvFiles(['apps/web/']);
    expect(JSON.parse(argsOf(all, 'CMD').at(-1) ?? 'null')).toEqual(['node', 'server.js']);
    expect(argsOf(all, 'WORKDIR').at(-1)).toBe('/app/apps/web');
    // The standalone output leaves the static files out.
    expect(argsOf(own, 'COPY').join('\n')).toMatch(/\.next\/static\/?\s+\S*\.next\/static\/?$/m);
  });

  it('AC-20: images.yml builds web on pull requests and pushes it only from main', () => {
    const [parsed] = yaml(IMAGES);
    const { build, publish } = map(parsed, 'jobs');
    expect(map(parsed, 'on')).toHaveProperty('pull_request');
    expect(at(parsed, 'on.push.branches')).toEqual(['main']);
    expect(inputs(build, 'target')).toEqual(TARGETS);
    expect(inputs(build, 'push').filter((push) => push !== 'false')).toEqual([]);
    expect(at(publish, 'if')).toMatch(/github\.event_name\s*==\s*'push'/);
    expect(inputs(publish, 'target')).toEqual(TARGETS);
    const names = TARGETS.flatMap((app) => [`${app}:\${{ github.sha }}`, `${app}:main`]);
    expect(inputs(publish, 'tags')).toEqual(names.map((name) => IMAGE + name).sort());
  });

  it('AC-21: web.yaml is a probed 2-replica Deployment behind a Service', () => {
    expect(at(yaml('deploy/k8s/kustomization.yaml')[0], 'resources')).toContain('web.yaml');
    const deployment = manifest('Deployment', 'web');
    expect(deployment).toMatchObject({ apiVersion: 'apps/v1', spec: { replicas: 2 } });
    const template = at(deployment, 'spec.template');
    expectSpreadByNode(template);
    const container = containerOf('web');
    expect(at(container, 'image')).toMatch(new RegExp(`^${IMAGE}web(?:[:@].+)?$`));
    // Kubernetes sets HOSTNAME to the pod name, and server.js listens on it.
    expect(envValue(container, 'HOSTNAME')).toBe('0.0.0.0');
    expect(envValue(container, 'PORT')).toBe('3000');
    for (const probe of ['readinessProbe', 'livenessProbe']) {
      expect(at(container, `${probe}.httpGet.path`), probe).toBe('/sign-in');
      const port = at(container, `${probe}.httpGet.port`);
      expect(portNumber(container, port), probe).toBe(3000);
    }
    for (const amount of ['requests.cpu', 'requests.memory', 'limits.cpu', 'limits.memory']) {
      expect(at(container, `resources.${amount}`), amount).toBeTruthy();
    }
    const service = manifest('Service', 'web');
    const selector = at(service, 'spec.selector');
    expect(selects(selector, template), 'Service selects the web pods').toBe(true);
    const apiPods = at(manifest('Deployment'), 'spec.template');
    expect(selects(selector, apiPods), 'web Service leaves the API pods').toBe(false);
    const apiSelector = at(manifest('Service'), 'spec.selector');
    expect(selects(apiSelector, template), 'API Service leaves the web pods').toBe(false);
    const [port] = list(service, 'spec.ports');
    expect(portNumber(container, at(port, 'targetPort') ?? at(port, 'port'))).toBe(3000);
  });

  it('AC-21: web.yaml refers to no Secret', () => {
    const objects = yaml('deploy/k8s/web.yaml').flatMap(objectsIn);
    // Covers envFrom, env valueFrom, volumes, projected volumes and pull secrets.
    const found = objects.flatMap(Object.keys).filter((key) => /secret/i.test(key));
    expect(found).toEqual([]);
    expect(objects).not.toContainEqual(expect.objectContaining({ kind: 'Secret' }));
  });

  it('AC-21: web.yaml lets only Traefik in, because the namespace denies the rest', () => {
    const traefik = {
      namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'traefik' } },
      podSelector: { matchLabels: { 'app.kubernetes.io/name': 'traefik' } },
    };
    const policy = manifest('NetworkPolicy', 'web');
    expect(at(policy, 'spec')).toEqual({
      podSelector: at(manifest('Deployment', 'web'), 'spec.selector'),
      policyTypes: ['Ingress'],
      ingress: [{ from: [traefik], ports: [{ protocol: 'TCP', port: 3000 }] }],
    });
  });

  it('AC-21: pdb.yaml gains a budget that keeps one web pod', () => {
    expect(budgets()).toHaveLength(3);
    expectOneBudget('web');
  });

  it('AC-22: the Ingress sends the API prefixes to the API and / to web, on one host', () => {
    const rules = list(manifest('Ingress'), 'spec.rules');
    expect(rules.map((rule) => at(rule, 'host'))).toEqual(['jobs.samuelbush.me']);
    const api = manifest('Service');
    const web = manifest('Service', 'web');
    const routes = list(rules[0], 'http.paths').map((path) => {
      const name = at(path, 'backend.service.name');
      const service = [api, web].find((item) => at(item, 'metadata.name') === name);
      const [port] = list(service, 'spec.ports');
      const backend = at(path, 'backend.service.port');
      expect([at(port, 'port'), at(port, 'name')]).toContain(
        at(backend, 'number') ?? at(backend, 'name'),
      );
      return `${String(at(path, 'pathType'))} ${String(at(path, 'path'))} ${String(name)}`;
    });
    const toApi = ['/auth', '/watches', '/unsubscribe', '/healthz'].map(
      (path) => `Prefix ${path} ${String(at(api, 'metadata.name'))}`,
    );
    const toWeb = `Prefix / ${String(at(web, 'metadata.name'))}`;
    expect(routes.sort()).toEqual([...toApi, toWeb].sort());
  });

  // Supports the manual AC-23: it proves only that the procedure is written down.
  it('AC-23: README.md writes down the check after deploying (text check only)', () => {
    const readme = read('deploy/k8s/README.md');
    for (const text of ['AC-23', '/sign-in', 'First check due']) {
      expect(readme).toContain(text);
    }
  });
});
