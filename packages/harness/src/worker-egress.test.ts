import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAllDocuments } from 'yaml';
import { REPO_ROOT } from './agents.ts';

const POLICY = 'deploy/k8s/worker-egress.yaml';
const URL_GUARD = 'apps/worker/src/fetch/url-guard.ts';
const EVERYWHERE = '0.0.0.0/0';

const read = (file: string) => readFileSync(join(REPO_ROOT, file), 'utf8');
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

function policy() {
  const docs = yaml(POLICY);
  expect(docs, `${POLICY} holds one document`).toHaveLength(1);
  return docs[0];
}

/** Kubernetes label selector rules. An empty selector matches every pod. */
function matches(selector: unknown, labels: Record<string, unknown>) {
  const equal = Object.entries(map(selector, 'matchLabels'));
  const expressions = list(selector, 'matchExpressions').map((expression) => {
    const key = String(at(expression, 'key'));
    const has = Object.hasOwn(labels, key);
    const listed = has && list(expression, 'values').includes(labels[key]);
    const results: Record<string, boolean> = {
      In: listed,
      NotIn: !listed,
      Exists: has,
      DoesNotExist: !has,
    };
    return results[String(at(expression, 'operator'))] ?? false;
  });
  return equal.every(([key, value]) => labels[key] === value) && expressions.every(Boolean);
}

/** The private and local IPv4 ranges the worker refuses. Read as text: harness may not import apps. */
function guardRanges() {
  const source = read(URL_GUARD);
  const ranges = [
    ...source.matchAll(/blockedIPv4\.addSubnet\(\s*'([\d.]+)',\s*(\d+),\s*'ipv4'\s*\)/g),
  ].map(([, address, prefix]) => `${address}/${prefix}`);
  // A range added in another form must fail here, not drop out of the comparison.
  expect(ranges, `every blockedIPv4 rule in ${URL_GUARD} is read`).toHaveLength(
    [...source.matchAll(/blockedIPv4\.add\w+\(/g)].length,
  );
  return ranges;
}

/** The `except` list of the one egress rule to 0.0.0.0/0. */
function publicExcept() {
  const blocks = list(policy(), 'spec.egress')
    .flatMap((rule) => list(rule, 'to'))
    .filter((peer) => at(peer, 'ipBlock.cidr') === EVERYWHERE);
  expect(blocks, `one egress rule to ${EVERYWHERE}`).toHaveLength(1);
  return list(blocks[0], 'ipBlock.except') as string[];
}

/** A rule with the Kubernetes default protocol filled in and lists in a fixed order. */
function normalised(rule: unknown) {
  const copy = structuredClone(rule) as { ports?: { protocol?: string }[]; to?: unknown[] };
  if (copy.ports) {
    copy.ports = copy.ports
      .map((port) => ({ ...port, protocol: port.protocol ?? 'TCP' }))
      .sort((a, b) => a.protocol.localeCompare(b.protocol));
  }
  for (const peer of copy.to ?? []) {
    (at(peer, 'ipBlock.except') as string[] | undefined)?.sort();
  }
  return copy;
}

const podPeer = (app: string) => ({ podSelector: { matchLabels: { app } } });

describe('worker-egress', () => {
  it('AC-1: the file is one egress NetworkPolicy in job-alerts, listed in the Kustomization', () => {
    const found = policy();
    expect(found).toMatchObject({
      apiVersion: 'networking.k8s.io/v1',
      kind: 'NetworkPolicy',
      metadata: { name: 'job-alerts-worker-egress', namespace: 'job-alerts' },
    });
    expect(at(found, 'spec.policyTypes')).toEqual(['Egress']);
    expect(at(found, 'spec.ingress'), 'no ingress rules').toBeUndefined();
    const [kustomization] = yaml('deploy/k8s/kustomization.yaml');
    expect(at(kustomization, 'resources')).toContain('worker-egress.yaml');
  });

  it('AC-1: the policy selects the worker pods, not the API or migration Job pods', () => {
    const selector = at(policy(), 'spec.podSelector');
    expect(selector, 'spec.podSelector').toBeDefined();
    for (const [file, selected] of [
      ['deploy/k8s/worker.yaml', true],
      ['deploy/k8s/api.yaml', false],
      ['deploy/k8s/jobs/migrate.yaml', false],
    ] as const) {
      const workload = yaml(file).find((doc) => at(doc, 'spec.template') !== undefined);
      const labels = map(workload, 'spec.template.metadata.labels');
      expect(Object.keys(labels).length, `${file} pod labels`).toBeGreaterThan(0);
      expect(matches(selector, labels), `selects the pods of ${file}`).toBe(selected);
    }
  });

  it('AC-2: the egress rules are exactly the four in the spec table', () => {
    const rules = list(policy(), 'spec.egress').map(normalised);
    expect(rules).toHaveLength(4);
    // One peer with both selectors: two peers would allow either of them.
    expect(rules).toContainEqual({
      to: [
        {
          namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } },
          podSelector: { matchLabels: { 'k8s-app': 'kube-dns' } },
        },
      ],
      ports: [
        { protocol: 'TCP', port: 53 },
        { protocol: 'UDP', port: 53 },
      ],
    });
    expect(rules).toContainEqual({
      to: [podPeer('postgres')],
      ports: [{ protocol: 'TCP', port: 5432 }],
    });
    expect(rules).toContainEqual({
      to: [podPeer('redis')],
      ports: [{ protocol: 'TCP', port: 6379 }],
    });
    // TCP with no port is every TCP port; no `ports` at all would let UDP out too.
    expect(rules).toContainEqual({
      to: [{ ipBlock: { cidr: EVERYWHERE, except: guardRanges().sort() } }],
      ports: [{ protocol: 'TCP' }],
    });
  });

  it('AC-2: no egress rule has an empty `to` or an IPv6 range', () => {
    const rules = list(policy(), 'spec.egress');
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      const peers = list(rule, 'to');
      expect(peers.length, 'an empty `to` allows every destination').toBeGreaterThan(0);
      for (const peer of peers) {
        expect(Object.keys(peer ?? {}).length, 'empty peer').toBeGreaterThan(0);
        const cidrs = [at(peer, 'ipBlock.cidr') ?? [], list(peer, 'ipBlock.except')].flat();
        expect(cidrs.filter((cidr) => String(cidr).includes(':'))).toEqual([]);
      }
    }
  });

  it('AC-3: the `except` list equals the private IPv4 ranges in url-guard.ts', () => {
    const ranges = guardRanges();
    const required = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16'];
    expect(ranges).toEqual(expect.arrayContaining(required));
    expect(new Set(publicExcept())).toEqual(new Set(ranges));
  });
});
