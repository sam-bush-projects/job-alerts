import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';
import { REPO_ROOT } from './agents.ts';

const POLICIES = 'deploy/k8s/network-policies.yaml';
const POSTGRES = 'job-alerts-postgres';
const REDIS = 'job-alerts-redis';

const read = (file: string) => readFileSync(join(REPO_ROOT, file), 'utf8');
const yaml = (file: string): unknown[] =>
  parseAllDocuments(read(file)).map((doc) => {
    expect(doc.errors, `${file} must be valid YAML`).toEqual([]);
    return doc.toJS() as unknown;
  });
type Obj = Record<string, unknown> | undefined;
const at = (value: unknown, path: string) =>
  path.split('.').reduce((node, key) => (node as Obj)?.[key], value);
const list = (value: unknown, path: string) => (at(value, path) ?? []) as unknown[];

function policy(name: string) {
  const found = yaml(POLICIES).find((doc) => at(doc, 'metadata.name') === name);
  expect(found, `${POLICIES} holds ${name}`).toBeDefined();
  return found;
}

/** Every (peer, port) pair a policy allows in one direction, however its rules group them. */
function connections(name: string, direction: 'ingress' | 'egress') {
  const found = policy(name);
  const rules = list(found, `spec.${direction}`);
  const types = at(found, 'spec.policyTypes') as string[] | undefined;
  // Kubernetes ignores the rules of a direction that `policyTypes` leaves out.
  if (types && rules.length > 0) {
    expect(types, `${name} policyTypes`).toContain(direction === 'ingress' ? 'Ingress' : 'Egress');
  }
  return rules.flatMap((rule) => {
    const peers = list(rule, direction === 'ingress' ? 'from' : 'to');
    const ports = list(rule, 'ports') as object[];
    expect(peers.length, `${name}: a rule with no peers allows everyone`).toBeGreaterThan(0);
    expect(ports.length, `${name}: a rule with no ports allows every port`).toBeGreaterThan(0);
    return peers.flatMap((peer) => {
      expect(at(peer, 'ipBlock'), `${name}: no ipBlock`).toBeUndefined();
      return ports.map((port) => ({ peer, port: { protocol: 'TCP', ...port } }));
    });
  });
}

const component = (name: string) => ({
  'app.kubernetes.io/name': 'job-alerts',
  'app.kubernetes.io/component': name,
});
const pods = (matchLabels: object) => ({ podSelector: { matchLabels } });
const inNamespace = (namespace: string, labels: object) => ({
  namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': namespace } },
  ...pods(labels),
});
const tcp = (peer: object, port: number) => ({ peer, port: { protocol: 'TCP', port } });
const dns = inNamespace('kube-system', { 'k8s-app': 'kube-dns' });
const toDns = [tcp(dns, 53), { peer: dns, port: { protocol: 'UDP', port: 53 } }];
const toPostgres = tcp(pods({ app: 'postgres' }), 5432);

function exactly(actual: unknown[], expected: unknown[], what: string) {
  expect(actual, what).toHaveLength(expected.length);
  expect(actual, what).toEqual(expect.arrayContaining(expected));
}

function podLabels(file: string) {
  const workload = yaml(file).find((doc) => at(doc, 'spec.template') !== undefined);
  const labels = (at(workload, 'spec.template.metadata.labels') ?? {}) as Record<string, unknown>;
  expect(Object.keys(labels).length, `${file} pod labels`).toBeGreaterThan(0);
  return labels;
}

/** Only `matchLabels` selectors; an empty one matches every pod. */
function matches(selector: unknown, labels: Record<string, unknown>) {
  expect(selector, 'a selector').toBeDefined();
  expect(at(selector, 'matchExpressions'), 'selectors use matchLabels').toBeUndefined();
  return Object.entries(at(selector, 'matchLabels') ?? {}).every(([k, v]) => labels[k] === v);
}

describe('network-policies', () => {
  it('AC-1: five NetworkPolicies in job-alerts, default-deny last, listed in the Kustomization', () => {
    const docs = yaml(POLICIES);
    expect(docs).toHaveLength(5);
    for (const doc of docs) {
      expect(doc).toMatchObject({
        apiVersion: 'networking.k8s.io/v1',
        kind: 'NetworkPolicy',
        metadata: { namespace: 'job-alerts' },
      });
    }
    const last = docs.at(-1);
    expect(at(last, 'metadata.name')).toBe('default-deny');
    expect(at(last, 'spec.podSelector')).toEqual({});
    exactly(list(last, 'spec.policyTypes'), ['Ingress', 'Egress'], 'policyTypes');
    expect(list(last, 'spec.ingress'), 'no ingress rules').toEqual([]);
    expect(list(last, 'spec.egress'), 'no egress rules').toEqual([]);
    const [kustomization] = yaml('deploy/k8s/kustomization.yaml');
    expect(at(kustomization, 'resources')).toContain('network-policies.yaml');
  });

  it('AC-2: the four allow policies hold exactly the connections in the spec table', () => {
    const traefik = inNamespace('traefik', { 'app.kubernetes.io/name': 'traefik' });
    const fromApps = (port: number, ...apps: string[]) =>
      apps.map((app) => tcp(pods(component(app)), port));
    const table = {
      'job-alerts-api': {
        ingress: [tcp(traefik, 3001)],
        egress: [toPostgres, tcp(pods({ app: 'redis' }), 6379), ...toDns],
      },
      'job-alerts-postgres': { ingress: fromApps(5432, 'api', 'worker', 'migrate'), egress: [] },
      'job-alerts-redis': { ingress: fromApps(6379, 'api', 'worker'), egress: [] },
      'job-alerts-migrate': { ingress: [], egress: [toPostgres, ...toDns] },
    };
    for (const [name, rules] of Object.entries(table)) {
      for (const direction of ['ingress', 'egress'] as const) {
        exactly(connections(name, direction), rules[direction], `${name} ${direction}`);
      }
    }
    for (const app of ['postgres', 'redis']) {
      expect(at(policy(`job-alerts-${app}`), 'spec.podSelector')).toEqual({
        matchLabels: { app },
      });
    }
  });

  it('AC-3: the selectors match the pod labels in the API, worker and Job manifests', () => {
    const labels = {
      api: podLabels('deploy/k8s/api.yaml'),
      worker: podLabels('deploy/k8s/worker.yaml'),
      migrate: podLabels('deploy/k8s/jobs/migrate.yaml'),
    };
    for (const own of ['api', 'migrate'] as const) {
      const selector = at(policy(`job-alerts-${own}`), 'spec.podSelector');
      for (const [app, podsOf] of Object.entries(labels)) {
        expect(matches(selector, podsOf), `${own} policy selects ${app}`).toBe(app === own);
      }
    }
    for (const [name, port, admitted] of [
      [POSTGRES, 5432, { api: true, worker: true, migrate: true }],
      [REDIS, 6379, { api: true, worker: true, migrate: false }],
    ] as const) {
      const allowed = connections(name, 'ingress').filter((c) => at(c, 'port.port') === port);
      for (const [app, podsOf] of Object.entries(labels)) {
        const admits = allowed.some(
          ({ peer }) =>
            at(peer, 'namespaceSelector') === undefined && matches(at(peer, 'podSelector'), podsOf),
        );
        expect(admits, `${name} admits ${app}`).toBe(admitted[app as keyof typeof admitted]);
      }
    }
  });

  // Supports the manual AC-4 and AC-5: it proves only that the procedure is written down.
  it('AC-4: README.md writes down the AC-4, AC-5 and undo commands (text check only)', () => {
    const readme = read('deploy/k8s/README.md');
    for (const command of [
      'kubectl -n default run netpol-probe',
      'api:job-alerts-api:80 postgres:postgres:5432 redis:redis:6379',
      'kubectl -n job-alerts rollout restart deploy/job-alerts-api deploy/job-alerts-worker',
      'https://jobs.samuelbush.me/auth/sign-in',
      'kubectl delete -f deploy/k8s/network-policies.yaml',
    ]) {
      expect(readme).toContain(command);
    }
  });

  it('AC-4: README.md undoes on the cluster, then on main before a deploy (text check only)', () => {
    const sections = read('deploy/k8s/README.md').split(/^## /m);
    for (const [title, command] of [
      ['Network policies', 'kubectl delete -f deploy/k8s/network-policies.yaml'],
      ['Worker egress', 'kubectl -n job-alerts delete networkpolicy job-alerts-worker-egress'],
    ] as const) {
      const section = sections.find((s) => s.startsWith(`${title}\n`)) ?? '';
      expect(section, title).toContain(command);
      const after = section.slice(section.indexOf(command) + command.length).replace(/\s+/g, ' ');
      expect(after, title).toMatch(/(remov|delet|drop|tak)[^.]*kustomization\.yaml/i);
      expect(after, title).toMatch(/`main`/);
      expect(after, title).toMatch(/before[^.]*approv/i);
    }
  });

  it('AC-5: the migration Job runs the image of the worker Deployment (text check only)', () => {
    const texts = {
      'deploy/k8s/README.md': read('deploy/k8s/README.md')
        .split(/^## /m)
        .find((section) => section.startsWith('Network policies\n')),
      'docs/specs/network-policies.md': /The commands for AC-5:\s*```bash\n(.*?)```/s.exec(
        read('docs/specs/network-policies.md'),
      )?.[1],
    };
    for (const [file, text = ''] of Object.entries(texts)) {
      const commands = text.replace(/\\\n\s*/g, '');
      expect(commands, file).not.toContain('kubectl apply -f deploy/k8s/jobs/migrate.yaml');
      expect(commands, file).toMatch(
        /kubectl -n job-alerts get deploy job-alerts-worker -o jsonpath=/,
      );
      const create = commands
        .split('\n')
        .find((line) => line.includes('deploy/k8s/jobs/migrate.yaml') && /\bsed\b/.test(line));
      expect(create, `${file} pipes the Job through sed`).toMatch(
        /\| *kubectl (-n job-alerts )?(apply|create) -f -/,
      );
    }
  });
});
