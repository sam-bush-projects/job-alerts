/** docs/specs/auto-deploy.md: deploy.sh and deploy-needed.sh run in temp repos, with stand-ins on PATH; images.yml parsed. */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse, parseAllDocuments } from 'yaml';
import { REPO_ROOT } from './agents.ts';
import { env, makeRepo, removeTemps, REPO, temp } from './conflict-autofix-fixture.ts';

type Manifest = {
  kind: string;
  metadata: { name: string };
  spec: { template: { spec: { containers: { image: string }[] } } };
};
const read = (file: string) => fs.readFileSync(join(REPO_ROOT, 'deploy/k8s', file), 'utf8');
const docs = (file: string) => parseAllDocuments(read(file)).map((doc) => doc.toJS() as Manifest);
const kustomization = parse(read('kustomization.yaml')) as { resources: string[] };
const deployments = kustomization.resources.flatMap(docs).filter((d) => d.kind === 'Deployment');
const names = deployments.map((d) => d.metadata.name);
const repoOf = (image: string) => image.replace(/:[^:/]*$/, '');
const images = deployments.map((d) => repoOf(d.spec.template.spec.containers[0]!.image));
const WORKER = 'ghcr.io/sam-bush-projects/job-alerts-worker';
const SECRET = 'SECRET-LOG someone@example.com';
const LOG_COMMAND = /kubectl [^\n]*logs job\/job-alerts-migrate/;
/** The call that polls the migration Job, until it reports that it completed or failed. */
const migrationWait = {
  label: 'poll',
  args: [
    /job-alerts-migrate/,
    /jsonpath=\{\.status\.conditions\[\?\(@\.status=="True"\)\]\.type\}/,
  ],
};
const reads = [...names.map((n) => `image:${n}`), 'last-job'];
const rollouts = names.map((n) => `rollout:${n}`);
const changing = ['delete', 'create', migrationWait.label, 'apply', ...rollouts, 'healthz'];

// kubectl, curl, sleep and date: each call but date records a label for what it does, the time, its argv
// and its stdin. Time passes only in `sleep` and in SLOW calls, which give up at their own time limit.
const STAND_IN = String.raw`#!/usr/bin/env bash
cmd=${'${0##*/}'} argv=("$@") words=() dir= stdin= label=unexpected
now=$(< "$STATE/clock")
[[ $cmd == date && $* == +%s ]] && { echo "$now"; exit 0; }
if [[ $cmd == kubectl ]]; then
  while (($#)); do
    case $1 in
      -n | --namespace | -o | --output | -l | --selector | --timeout | --for | --cascade) shift ;;
      -f | --filename) [[ $2 == - ]] && stdin=1; shift ;;
      -f- | --filename=-) stdin=1 ;;
      -k | --kustomize) dir=$2; shift ;;
      --kustomize=*) dir=${'${1#*=}'} ;;
      -*) ;;
      *) words+=("$1") ;;
    esac
    shift
  done
  kind=${'${words[1]-}'}
  name=${'${words[*]: -1}'}
  name=${'${name##*/}'}
  case "${'${words[0]-}'} ${'${kind%%[/.]*}'}" in
    'get deploy' | 'get deployment' | 'get deployments') label=image:$name ;;
    'get job' | 'get jobs') label=last-job ;;
    'get pod' | 'get pods') label=pods ;;
    'delete job' | 'delete jobs') label=delete ;;
    'rollout status') label=rollout:$name ;;
    create* | wait* | apply* | logs*) label=${'${words[0]}'} ;;
  esac
else
  [[ $cmd == sleep ]] && label=sleep
  [[ $cmd == curl ]] && label=healthz
fi
[[ $label == last-job && "${'${argv[*]}'}" == *'@.status=="True"'* ]] && label=poll
{ printf '%s\037' "$label" "$now" "$cmd" "${'${argv[@]}'}"; printf '\035'; [[ $stdin ]] && cat; printf '\036'; } >> "$STATE/calls"
failed=
if [[ $label == "$FAIL" ]]; then
  printf x >> "$STATE/failed"
  (($(wc -c < "$STATE/failed") <= FAIL_TIMES)) && failed=1
fi
took=0 limit= late=
for entry in $SLOW; do [[ ${'${entry%=*}'} == "$label" ]] && took=${'${entry##*=}'}; done
[[ " ${'${argv[*]}'} " =~ \ (--timeout|--max-time|-m)[=\ ]([0-9]+) ]] && limit=${'${BASH_REMATCH[2]}'}
[[ $limit ]] && ((took > limit)) && took=$limit late=1 failed=1
[[ $cmd == sleep ]] && took=${'${1%s}'}
echo $((now + took)) > "$STATE/clock"
[[ $cmd == curl && $late ]] && exit 28
if [[ $cmd == curl ]]; then
  code=200
  [[ $failed ]] && code=503
  [[ " $* " =~ \ (-w|--write-out) ]] && printf '%s' "$code"
  [[ $failed && " $* " =~ \ (-[a-zA-Z]*f[a-zA-Z]*|--fail(-with-body)?)\  ]] && exit 22
  exit 0
fi
[[ $failed ]] && { echo "error: $label failed" >&2; exit 1; }
ignore=
[[ " ${'${argv[*]}'} " == *' --ignore-not-found'* ]] && ignore=1
case $label in
  image:*)
    if [[ -f $STATE/$label ]]; then cat "$STATE/$label"; elif [[ ! $ignore ]]; then exit 1; fi ;;
  last-job) [[ -f $STATE/job-failed ]] && printf True ;;
  delete) [[ $ignore ]] || exit 1 ;;
  create) echo "$now" > "$STATE/created" ;;
  poll) ((now - $(< "$STATE/created") >= JOB_AFTER)) && printf '%s' "$JOB_TYPES" ;;
  pods) echo POD-STATUS ;;
  apply)
    cp "$dir/kustomization.yaml" "$STATE/overlay.yaml" && (cd "$dir" && pwd -P) > "$STATE/overlay-dir" ;;
  logs) echo '${SECRET}' ;;
esac
exit 0
`;

let template = '';
let bin = '';
const sha = { head: '', older: '', newer: '' };
beforeAll(() => {
  template = temp();
  const git = makeRepo(template, () => {});
  fs.cpSync(join(REPO_ROOT, 'deploy/k8s'), join(template, 'deploy/k8s'), { recursive: true });
  git('add', 'deploy');
  git('commit', '-q', '--no-verify', '-m', 'deploy');
  git('commit', '-q', '--no-verify', '--allow-empty', '-m', 'newer');
  git('switch', '-q', '--detach', 'HEAD^');
  const rev = (ref: string) => git('rev-parse', ref).trim();
  Object.assign(sha, { head: rev('HEAD'), older: rev('HEAD^'), newer: rev('main') });
  bin = temp();
  for (const name of ['kubectl', 'curl', 'sleep', 'date']) {
    fs.writeFileSync(join(bin, name), STAND_IN, { mode: 0o755 });
  }
});
afterAll(removeTemps);

type Options = {
  /** Image tag per Deployment, instead of an older commit. `null`: it doesn't exist. */
  tags?: Record<string, string | null>;
  fail?: string;
  failTimes?: number;
  jobFailed?: boolean;
  dirty?: string[];
  /** Seconds that a call takes, by its label. */
  slow?: Record<string, number>;
  /** What the new migration Job reports, this many seconds after it is created. */
  jobAfter?: number;
  jobTypes?: string;
};

/** Copies the repo, runs deploy.sh from another directory and returns what it did. */
function deploy(options: Options = {}) {
  const { tags = {}, fail = '', failTimes = 999, jobFailed, dirty = [], slow = {} } = options;
  const { jobAfter = 0, jobTypes = 'SuccessCriteriaMet Complete' } = options;
  const root = fs.realpathSync(temp());
  const state = temp();
  fs.cpSync(template, root, { recursive: true });
  for (const file of dirty) fs.appendFileSync(join(root, file), '# edited\n');
  names.forEach((name, i) => {
    const tag = name in tags ? tags[name] : sha.older;
    if (tag) fs.writeFileSync(join(state, `image:${name}`), `${images[i]}:${tag}`);
  });
  if (jobFailed) fs.writeFileSync(join(state, 'job-failed'), '');
  fs.writeFileSync(join(state, 'clock'), '1000000');
  const tree = () => [
    spawnSync('git', ['status', '--porcelain', '-uall'], { cwd: root, env }).stdout.toString(),
    ...fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => !/^\.git/.test(f)),
  ];
  const before = tree().sort();
  const res = spawnSync('bash', [join(root, 'deploy/k8s/deploy.sh')], {
    cwd: state,
    encoding: 'utf8',
    input: '',
    timeout: 20_000,
    env: {
      ...env,
      PATH: `${bin}:${env.PATH}`,
      STATE: state,
      FAIL: fail,
      FAIL_TIMES: String(failTimes),
      SLOW: Object.entries(slow)
        .map((entry) => entry.join('='))
        .join(' '),
      JOB_AFTER: String(jobAfter),
      JOB_TYPES: jobTypes,
    },
  });
  const output = res.stdout + res.stderr;
  const file = (name: string) =>
    fs.existsSync(join(state, name)) ? fs.readFileSync(join(state, name), 'utf8') : '';
  const calls = file('calls')
    .split('\x1e')
    .filter(Boolean)
    .map((record) => {
      const [head = '', stdin = ''] = record.split('\x1d');
      const [label = '', at = '', cmd = '', ...args] = head.split('\x1f').slice(0, -1);
      return { label, at: Number(at), cmd, args, stdin };
    });
  const labels = calls.map((c) => c.label);
  const overlayDir = file('overlay-dir').trim();

  // What holds for every run.
  expect(labels, output).not.toContain('unexpected');
  expect(labels, 'the migration log is never read').not.toContain('logs');
  expect(output).not.toContain(SECRET);
  for (const { label, cmd, args } of calls) {
    if (cmd !== 'kubectl' || label === 'apply') continue;
    expect(args.join(' '), label).toMatch(/(^| )(-n ?|--namespace[= ])job-alerts( |$)/);
  }
  expect(tree().sort(), 'nothing is left in the working tree').toEqual(before);
  if (overlayDir) expect(fs.existsSync(overlayDir), 'the overlay is removed').toBe(false);

  const changes = labels.filter((label) => changing.includes(label));
  const call = (label: string) => calls.find((c) => c.label === label)!;
  const overlay = file('overlay.yaml');
  const end = Number(file('clock'));
  return {
    status: res.status,
    output,
    calls,
    labels,
    changes,
    call,
    end,
    root,
    overlay,
    overlayDir,
  };
}

type Obj = {
  kind: string;
  metadata: { name: string; namespace?: string; annotations?: Record<string, string> };
  type?: string;
  rules?: Rule[];
  roleRef?: object;
  subjects?: { kind: string; name: string; namespace?: string }[];
};
type Rule = { apiGroups: string[]; resources: string[]; verbs: string[]; resourceNames?: string[] };
/** The rows of "What CI may do" whose objects the Kustomization renders: apiGroup, resource, verbs. */
const RENDERED: Record<string, [string, string, string[]]> = {
  Deployment: ['apps', 'deployments', ['get', 'patch', 'list', 'watch']],
  Service: ['', 'services', ['get', 'patch']],
  Ingress: ['networking.k8s.io', 'ingresses', ['get', 'patch']],
  PodDisruptionBudget: ['policy', 'poddisruptionbudgets', ['get', 'patch']],
  NetworkPolicy: ['networking.k8s.io', 'networkpolicies', ['get', 'patch']],
};
/** One entry per permission, so that how the Role groups and orders its rules doesn't matter. */
const grants = (rules: Rule[]) => [
  ...new Set(
    rules.flatMap(({ apiGroups, resources, verbs, resourceNames }) =>
      apiGroups.flatMap((group) =>
        resources.flatMap((resource) =>
          (resourceNames?.length ? resourceNames : ['(any name)']).flatMap((name) =>
            verbs.map((verb) => `${group}/${resource} ${name} ${verb}`),
          ),
        ),
      ),
    ),
  ),
];
const deployer = () => docs('deployer.yaml') as unknown as Obj[];
const one = (kind: string) => {
  const found = deployer().filter((o) => o.kind === kind);
  expect(found, kind).toHaveLength(1);
  return found[0]!;
};

type Step = {
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
};
type Concurrency = string | { group: string; 'cancel-in-progress'?: boolean | string };
type Job = {
  if?: string;
  needs?: string | string[];
  environment?: string | { name: string };
  permissions?: unknown;
  'timeout-minutes'?: number;
  concurrency?: Concurrency;
  outputs?: Record<string, string>;
  steps: Step[];
};
type Workflow = {
  on: { push: { branches: string[] } };
  concurrency?: Concurrency;
  permissions?: unknown;
  jobs: Record<string, Job>;
};
const workflow = () =>
  parse(fs.readFileSync(join(REPO_ROOT, '.github/workflows/images.yml'), 'utf8')) as Workflow;
const DEPLOY_SECRETS = ['KUBECONFIG'];

type Context = Record<string, object>;
/** Enough of GitHub's expression syntax for `if:` and `concurrency:` in this workflow. */
function evaluate(expression: string, context: Context): unknown {
  const js = expression.replace(
    /'(?:[^']|'')*'|==|!=|\b(?:github|matrix|needs)(?:\.[\w-]+)+/g,
    (token) => {
      if (token === '==' || token === '!=') return `${token}=`;
      if (token.startsWith("'")) return JSON.stringify(token.slice(1, -1).replaceAll("''", "'"));
      const value = token
        .split('.')
        .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], context);
      return JSON.stringify(value ?? '');
    },
  );
  const format = (text: string, ...values: unknown[]) =>
    text.replace(/\{(\d+)\}/g, (_, i) => String(values[Number(i)]));
  const startsWith = (text: string, start: string) => text.startsWith(start);
  return new Function('format', 'startsWith', 'success', `return (${js});`)(
    format,
    startsWith,
    () => true,
  );
}
const render = (template: unknown, context: Context) =>
  String(template ?? '').replace(/\$\{\{(.*?)\}\}/g, (_, e: string) =>
    String(evaluate(e, context)),
  );
const event = (event_name: string, ref: string, id = '1'): Context => ({
  github: { event_name, ref, sha: id.repeat(64), run_id: id, workflow: 'Images' },
});
const pushes = [event('push', 'refs/heads/main', '1'), event('push', 'refs/heads/main', '2')];
function concurrency(value: Concurrency | undefined, context: Context) {
  expect(value, 'concurrency').toBeDefined();
  const { group, 'cancel-in-progress': cancel = false } =
    typeof value === 'string' ? { group: value } : value!;
  return { group: render(group, context), cancel: render(cancel, context) };
}
const deployJob = () => {
  const job = workflow().jobs.deploy;
  expect(job, 'images.yml has a deploy job').toBeDefined();
  return job!;
};

const NEEDED = '.github/scripts/deploy-needed.sh';
/** `gh api` for the two reads, with GitHub's JSON from $STATE. */
const GH = String.raw`#!/usr/bin/env bash
url= filter=
while (($#)); do
  case $1 in -q | --jq) filter=$2; shift ;; -H | --header) shift ;; repos/*) url=$1 ;; esac
  shift
done
case $url in
  'repos/${REPO}/deployments?'*environment=production*) call=list file=list ;;
  repos/${REPO}/deployments/*/statuses*) call=statuses id=${'${url%/statuses*}'} file=statuses-${'${id##*/}'} ;;
  *) echo "$url" >> "$STATE/unexpected"; exit 1 ;;
esac
[[ $FAIL == "$call" ]] && { echo '{"message":"Bad Gateway"}'; exit 1; }
[[ $GARBLE == "$call" ]] && { echo '<html>'; exit 0; }
if [[ $filter ]]; then jq -r "$filter" "$STATE/$file"; else cat "$STATE/$file"; fi
`;

type Deployed = { sha: string; states?: string[]; id?: number; day?: number };
type Repo = {
  a: string;
  commit: (...files: string[]) => string;
  git: (...args: string[]) => string;
};
const SUCCESS = ['success', 'in_progress', 'waiting'];

/** Runs deploy-needed.sh in a new repo, after `arrange` added commits and listed the deployments. */
function needed(arrange: (repo: Repo) => Deployed[], { fail = '', garble = '' } = {}) {
  const root = temp();
  const state = temp();
  const git = makeRepo(root, () => {});
  const commit = (...files: string[]) => {
    for (const file of files) {
      fs.mkdirSync(dirname(join(root, file)), { recursive: true });
      fs.appendFileSync(join(root, file), 'change\n');
    }
    git('add', '--', ...files);
    git('commit', '-q', '--no-verify', '-m', 'change');
    return git('rev-parse', 'HEAD').trim();
  };
  expect(fs.existsSync(join(REPO_ROOT, NEEDED)), `${NEEDED} exists`).toBe(true);
  fs.cpSync(join(REPO_ROOT, NEEDED), join(root, NEEDED));
  git('add', NEEDED); // goes into commit A, unchanged
  const deployed = arrange({ a: commit('apps/api/src/main.ts'), commit, git });
  const list = deployed.map(({ sha, states = SUCCESS, id = 1, day = 1 }) => {
    const statuses = states.map((s) => ({ state: s }));
    fs.writeFileSync(join(state, `statuses-${id}`), JSON.stringify(statuses));
    return { id, sha, environment: 'production', created_at: `2026-12-0${day}T00:00:00Z` };
  });
  fs.writeFileSync(join(state, 'list'), JSON.stringify(list));
  fs.writeFileSync(join(state, 'gh'), GH, { mode: 0o755 });
  const res = spawnSync('bash', [join(root, NEEDED)], {
    cwd: root,
    encoding: 'utf8',
    timeout: 20_000,
    env: {
      ...env,
      PATH: `${state}:${env.PATH}`,
      STATE: state,
      FAIL: fail,
      GARBLE: garble,
      GH_TOKEN: 'token',
      GITHUB_REPOSITORY: REPO,
      GITHUB_OUTPUT: join(state, 'output'),
    },
  });
  const output = res.stdout + res.stderr;
  expect(res.status, output).toBe(0);
  expect(fs.existsSync(join(state, 'unexpected')), 'only the two reads').toBe(false);
  const answers = fs.readFileSync(join(state, 'output'), 'utf8').match(/^needed=.*$/gm);
  expect(answers, output).toEqual([expect.stringMatching(/^needed=(true|false)$/)]);
  const answer = answers![0] === 'needed=true';
  expect(res.stdout.includes('nothing to deploy'), output).toBe(!answer);
  return answer;
}
/** A deployed, then one commit per group of files. */
const since = (...commits: string[][]) =>
  needed(({ a, commit }) => {
    for (const files of commits) commit(...files);
    return [{ sha: a }];
  });

const words = (text: string) => text.trim().split(/\s+/);
const DEV_ONLY = words(`packages/harness/package.json packages/retro/package.json
  packages/test-utils/package.json`);
/** The counted paths of the spec's Skipping section. */
const PATHS =
  words(`.github/workflows/images.yml Dockerfile .dockerignore package.json pnpm-lock.yaml
  pnpm-workspace.yaml tsconfig.base.json patches apps/api apps/web apps/worker packages/db
  packages/shared deploy/k8s`);
const NOT_COUNTED = words(`docs/specs/a.md apps/api/AGENTS.md deploy/k8s/README.md
  apps/worker/src/a.test.ts packages/shared/src/a.test.ts apps/web/app/a.test.tsx
  deploy/k8s/deployer.yaml deploy/k8s/data/postgres.yaml packages/harness/src/specs.ts`);

function expectArgs(call: { args: string[] }, ...patterns: RegExp[]) {
  for (const pattern of patterns) expect(call.args.join(' ')).toMatch(pattern);
}

describe('auto-deploy', { timeout: 30_000 }, () => {
  it('AC-3: the Kustomization lists only plain files, with a Deployment per app', () => {
    expect(Object.keys(kustomization).sort()).toEqual(['apiVersion', 'kind', 'resources']);
    for (const file of kustomization.resources) {
      expect(fs.statSync(join(REPO_ROOT, 'deploy/k8s', file)).isFile(), file).toBe(true);
    }
    expect([...names].sort()).toEqual(['job-alerts-api', 'job-alerts-web', 'job-alerts-worker']);
  });

  it('AC-3: reads first, then migrates, applies, waits for each rollout and checks /healthz', () => {
    const run = deploy();
    expect(run.status, run.output).toBe(0);
    const first = run.labels.indexOf('delete');
    expect(run.labels.slice(0, first).sort()).toEqual([...reads].sort());
    const after = run.labels.slice(first);
    expect(after.slice(0, 4)).toEqual(changing.slice(0, 4));
    expect(after.slice(4, -1).sort()).toEqual([...rollouts].sort());
    expect(after.at(-1)).toBe('healthz');
    for (const name of names) {
      expectArgs(run.call(`image:${name}`), /--ignore-not-found/, /jsonpath=.*image/);
    }
    expectArgs(
      run.call('last-job'),
      /job-alerts-migrate/,
      /--ignore-not-found/,
      /jsonpath=.*Failed/,
    );
    expectArgs(
      run.call('delete'),
      /job-alerts-migrate/,
      /--ignore-not-found/,
      /--cascade[= ]foreground/,
      /--timeout[= ]60s/,
    );
    expect(run.call('delete').args.join(' ')).not.toMatch(/--wait[= ]false/);
    expectArgs(run.call(migrationWait.label), ...migrationWait.args);
    expectArgs(run.call('healthz'), /https:\/\/jobs\.samuelbush\.me\/healthz/);
  });

  it('AC-3: creates the Job and applies the Kustomization at the checked-out commit', () => {
    const run = deploy();
    expect(sha.head).toHaveLength(64);
    const job = docs('jobs/migrate.yaml')[0]!;
    job.spec.template.spec.containers[0]!.image = `${WORKER}:${sha.head}`;
    expect(parse(run.call('create')?.stdin ?? ''), run.output).toMatchObject(job);
    expect(run.overlay, run.output).not.toBe('');
    const overlay = parse(run.overlay) as {
      resources: string[];
      images: { name: string; newTag: unknown }[];
    };
    expect(overlay.resources).toHaveLength(1);
    expect(overlay.resources[0]).not.toMatch(/^\//);
    expect(resolve(run.overlayDir, overlay.resources[0]!)).toBe(join(run.root, 'deploy/k8s'));
    expect([...overlay.images].sort((a, b) => a.name.localeCompare(b.name))).toEqual(
      [...images].sort().map((name) => ({ name, newTag: sha.head })),
    );
  });

  it.each(reads)('AC-3: a failing read (%s) exits 1 and changes nothing', (fail) => {
    const run = deploy({ fail });
    expect(run.status, run.output).toBe(1);
    expect(run.changes).toEqual([]);
  });

  it.each(changing)('AC-3: a failing %s exits 1 and makes no later call', (fail) => {
    const run = deploy({ fail });
    expect(run.status, run.output).toBe(1);
    expect(run.changes.at(-1), run.output).toBe(fail);
    expect(run.changes.slice(0, run.changes.indexOf(fail))).not.toContain(fail);
    if (fail === migrationWait.label) expect(run.output).toMatch(LOG_COMMAND);
    if (fail !== 'healthz') return;
    const slept = run.calls.filter((c) => c.label === 'sleep');
    const seconds = slept.reduce((total, c) => total + Number(c.args[0]), 0);
    expect(seconds, 'retries for 60 seconds').toBeGreaterThanOrEqual(50);
    expect(seconds).toBeLessThanOrEqual(60);
  });

  it('AC-3: retries /healthz until it answers 200', () => {
    const run = deploy({ fail: 'healthz', failTimes: 3 });
    expect(run.status, run.output).toBe(0);
    expect(run.labels.filter((label) => label === 'healthz')).toHaveLength(4);
  });

  it('AC-3: uncommitted changes outside deploy/k8s do not stop the deploy', () => {
    const run = deploy({ dirty: ['f.md', 'deploy/untracked.md'] });
    expect(run.status, run.output).toBe(0);
  });

  it.each(['deploy/k8s/api.yaml', 'deploy/k8s/extra.yaml'])(
    'AC-3: uncommitted changes (%s) exit 1 and call nothing',
    (file) => {
      const run = deploy({ dirty: [file] });
      expect(run.status, run.output).toBe(1);
      expect(run.calls).toEqual([]);
      expect(run.output).toMatch(/uncommitted/i);
      expect(run.output).toContain('deploy/k8s');
    },
  );

  const newer = /a newer commit is already deployed/;
  const refusals: [string, () => Options, RegExp][] = [
    ['a failed last migration Job', () => ({ jobFailed: true }), LOG_COMMAND],
    ...names.map((name): [string, () => Options, RegExp] => [
      `a newer commit on ${name}`,
      () => ({ tags: { [name]: sha.newer } }),
      newer,
    ]),
    [
      'a commit unknown to the clone',
      () => ({ tags: { [names[0]!]: 'a'.repeat(64) } }),
      /git fetch/,
    ],
  ];
  it.each(refusals)('AC-3: %s exits 1, says so and changes nothing', (_, options, message) => {
    const run = deploy(options());
    expect(run.status, run.output).toBe(1);
    expect(run.output).toMatch(message);
    expect(run.changes).toEqual([]);
  });

  it.each([
    ['the same commit', () => sha.head],
    ['the tag main', () => 'main'],
    ['no Deployment yet', () => null],
  ])('AC-3: deploys over %s (an older commit is the default case)', (_, tag) => {
    const run = deploy({ tags: Object.fromEntries(names.map((name) => [name, tag()])) });
    expect(run.status, run.output).toBe(0);
    expect(run.changes).toHaveLength(changing.length);
  });

  it('AC-2: deployer.yaml holds only a ServiceAccount, its token, a Role and a RoleBinding', () => {
    expect(
      deployer()
        .map((o) => o.kind)
        .sort(),
    ).toEqual(['Role', 'RoleBinding', 'Secret', 'ServiceAccount']);
    for (const o of deployer()) expect(o.metadata.namespace, o.kind).toBe('job-alerts');
  });

  it('AC-2: the token Secret is for that ServiceAccount and has no data', () => {
    const token = one('Secret');
    expect(token.type).toBe('kubernetes.io/service-account-token');
    expect(token.metadata.annotations).toMatchObject({
      'kubernetes.io/service-account.name': one('ServiceAccount').metadata.name,
    });
    expect(token).not.toHaveProperty('data');
    expect(token).not.toHaveProperty('stringData');
  });

  it('AC-2: the RoleBinding binds that ServiceAccount to that Role', () => {
    const binding = one('RoleBinding');
    expect(binding.roleRef).toEqual({
      apiGroup: 'rbac.authorization.k8s.io',
      kind: 'Role',
      name: one('Role').metadata.name,
    });
    expect(binding.subjects).toHaveLength(1);
    expect(binding.subjects![0]).toMatchObject({
      kind: 'ServiceAccount',
      name: one('ServiceAccount').metadata.name,
    });
    expect(binding.subjects![0]!.namespace ?? 'job-alerts').toBe('job-alerts');
  });

  it('AC-2: the Role rules equal the table in What CI may do, by name', () => {
    const rendered = kustomization.resources.flatMap(docs) as unknown as Obj[];
    const expected: Rule[] = rendered.map(({ kind, metadata }) => {
      expect(Object.keys(RENDERED), `${kind} ${metadata.name}`).toContain(kind);
      const [group, resource, verbs] = RENDERED[kind]!;
      return { apiGroups: [group], resources: [resource], resourceNames: [metadata.name], verbs };
    });
    expected.push(
      {
        apiGroups: ['batch'],
        resources: ['jobs'],
        resourceNames: ['job-alerts-migrate'],
        verbs: ['get', 'list', 'watch', 'patch', 'delete'],
      },
      { apiGroups: ['batch'], resources: ['jobs'], verbs: ['create'] },
      { apiGroups: [''], resources: ['pods'], verbs: ['get', 'list'] },
    );
    const rules = one('Role').rules!;
    for (const rule of rules) expect(rule).not.toHaveProperty('nonResourceURLs');
    const actual = grants(rules);
    expect(actual.sort()).toEqual(grants(expected).sort());
    expect(actual.join('\n')).not.toContain('*');
    expect(actual.filter((g) => /\/(deployments|services) (postgres|redis) /.test(g))).toEqual([]);
  });

  it('AC-2: namespace.yaml enforces the baseline level and is not in the Kustomization', () => {
    expect(docs('namespace.yaml')[0]).toMatchObject({
      metadata: { labels: { 'pod-security.kubernetes.io/enforce': 'baseline' } },
    });
    expect(kustomization.resources).not.toContain('namespace.yaml');
  });

  it('AC-2: the worker must stay up for 15 seconds to count as ready', () => {
    expect(docs('worker.yaml')[0]).toMatchObject({ spec: { minReadySeconds: 15 } });
  });

  it('AC-1: deploy runs only on a push to main, after publish, in production', () => {
    const job = deployJob();
    expect(workflow().on.push.branches).toEqual(['main']);
    const condition = String(job.if).replace(/^\s*\$\{\{(.*)\}\}\s*$/s, '$1');
    const runs = (context: Context) => Boolean(evaluate(condition, context));
    expect(runs(pushes[0]!), 'push to main').toBe(true);
    expect(runs(event('pull_request', 'refs/pull/1/merge'))).toBe(false);
    expect(runs(event('merge_group', 'refs/heads/gh-readonly-queue/main/pr-1'))).toBe(false);
    expect([job.needs].flat()).toContain('publish');
    const environment = job.environment;
    expect(typeof environment === 'string' ? environment : environment?.name).toBe('production');
    expect(job['timeout-minutes']).toBe(15);
    expect(job.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
  });

  it('AC-1: deploy joins the tailnet with a pinned action, runs deploy.sh and cleans up', () => {
    const { steps } = deployJob();
    const checkout = steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with).toMatchObject({ 'fetch-depth': 0 });
    const tailscale = steps.filter((s) => s.uses?.startsWith('tailscale/github-action@'));
    expect(tailscale).toHaveLength(1);
    expect(tailscale[0]!.uses).toMatch(/@[0-9a-f]{40}$/);
    const id = String(tailscale[0]!.with?.['oauth-client-id']);
    expect(id, 'a literal client ID').toMatch(/^[A-Za-z0-9]+-[A-Za-z0-9]+$/);
    // Equal, not a subset: a stored secret such as `oauth-secret` or `authkey` fails here.
    expect(tailscale[0]!.with).toEqual({
      'oauth-client-id': id,
      audience: `api.tailscale.com/${id}`,
      tags: 'tag:ci',
    });
    expect(JSON.stringify(steps)).toMatch(/secrets\.KUBECONFIG\b/);
    const deployAt = steps.findIndex((s) => s.run?.includes('deploy/k8s/deploy.sh'));
    expect(deployAt, 'a step runs deploy.sh').toBeGreaterThan(steps.indexOf(tailscale[0]!));
    const written = />\s*("\$RUNNER_TEMP\/[\w.-]+")/.exec(steps.map((s) => s.run).join('\n'))?.[1];
    expect(written, 'a step writes the kubeconfig').toBeDefined();
    const cleanUp = steps.findIndex(
      (s) =>
        /\balways\(\)/.test(s.if ?? '') && /\brm\b/.test(s.run ?? '') && s.run!.includes(written!),
    );
    expect(cleanUp, 'an always() step removes the kubeconfig').toBeGreaterThan(deployAt);
  });

  it('AC-1: only deploy may ask GitHub for a signed token', () => {
    const { jobs, permissions: top } = workflow();
    const others = Object.entries(jobs).filter(([name]) => name !== 'deploy');
    // A string such as `write-all` would grant id-token without naming it.
    expect(top, 'top level').toBeTypeOf('object');
    for (const [name, granted] of [
      ['top level', top],
      ...others.map(([n, j]) => [n, j.permissions]),
    ]) {
      expect(typeof (granted ?? {}), String(name)).toBe('object');
      expect(granted ?? {}, String(name)).not.toHaveProperty('id-token');
    }
  });

  it('AC-1: the runbook names the exact identity that Tailscale trusts', () => {
    const access = fs
      .readFileSync(join(REPO_ROOT, 'deploy/k8s/README.md'), 'utf8')
      .split('\n## CI access')[1]!
      .split('\n## ')[0]!;
    expect(access).toContain(
      '`repo:sam-bush-projects@368335401/job-alerts@1483018989:environment:production`',
    );
    expect(access).toContain('`ref` = `refs/heads/main`');
    expect(access).not.toContain('TS_OAUTH_');
  });

  it('AC-1: each push has its own concurrency group and cancels nothing', () => {
    const [a, b] = pushes.map((push) => concurrency(workflow().concurrency, push));
    expect(a!.group).not.toBe(b!.group);
    expect([a!.cancel, b!.cancel]).toEqual(['false', 'false']);
  });

  it('AC-1: publish has one group per image and deploy one group, shared by every push', () => {
    const { jobs, concurrency: top } = workflow();
    const groups = (job: Job, matrix: Record<string, string> = {}) =>
      pushes.map((push) => {
        const { group, cancel } = concurrency(job.concurrency, { ...push, matrix });
        expect(cancel, group).toBe('false');
        expect(group).not.toBe(concurrency(top, push).group);
        return group;
      });
    const images = ['api', 'web', 'worker'].map((target) => groups(jobs.publish!, { target }));
    const deploys = groups(deployJob());
    for (const [first, second] of [...images, deploys]) expect(first).toBe(second);
    const all = [...images, deploys].map(([first]) => first);
    expect(new Set(all).size, all.join()).toBe(4);
  });

  it('AC-1: only deploy uses production and its secrets, and no run: line holds a secret', () => {
    const { jobs, ...rest } = workflow();
    deployJob();
    const secret = new RegExp(`secrets\\W+(${DEPLOY_SECRETS.join('|')})\\b|"secrets":"inherit"`);
    expect(JSON.stringify(rest)).not.toMatch(secret);
    for (const [name, job] of Object.entries(jobs)) {
      for (const { run = '' } of job.steps) expect(run, name).not.toMatch(/\$\{\{\s*secrets\b/);
      if (name === 'deploy') continue;
      expect(JSON.stringify(job), name).not.toMatch(secret);
      expect(JSON.stringify(job.environment ?? ''), name).not.toContain('production');
    }
  });

  it.each([0, 7, 101])('AC-4: a migration that fails after %i s is seen within 5 s', (after) => {
    const run = deploy({ jobAfter: after, jobTypes: 'FailureTarget Failed' });
    expect(run.status, run.output).toBe(1);
    expect(run.changes).not.toContain('apply');
    expect(run.output).toContain('POD-STATUS');
    expect(run.output).toMatch(LOG_COMMAND);
    expect(run.call('pods').at - run.call('create').at).toBeLessThanOrEqual(after + 5);
  });

  it('AC-4: a migration may take 260 s, and one that never completes stops at 270 s', () => {
    const slow = deploy({ jobAfter: 260, jobTypes: 'Complete' });
    expect(slow.status, slow.output).toBe(0);
    const run = deploy({ jobAfter: 99_999 });
    expect(run.status, run.output).toBe(1);
    expect(run.changes).not.toContain('apply');
    expect(run.output).toContain('POD-STATUS');
    expect(run.output).toMatch(LOG_COMMAND);
    expect(run.output, 'the pod and its log are deleted soon').toMatch(/delet/i);
    const waited = run.end - run.call('create').at;
    expect(waited).toBeGreaterThanOrEqual(265);
    expect(waited).toBeLessThanOrEqual(270);
  });

  it('AC-4: an old Job that is not gone after 60 s stops the deploy', () => {
    const run = deploy({ slow: { delete: 999 } });
    expect(run.status, run.output).toBe(1);
    expect(run.changes).toEqual(['delete']);
    expect(run.output).toContain('POD-STATUS');
    expect(run.output).toMatch(LOG_COMMAND);
  });

  it.each([
    [{ api: 100, web: 100, worker: 99 }, null],
    [{ api: 101, web: 101, worker: 101 }, /^deploy: the rollout of worker did not finish/m],
    [{ api: 150, web: 150, worker: 1 }, /^deploy: no time left for the rollout of worker/m],
  ])('AC-4: rollouts that take %j s share 300 s (message %s)', (seconds, message) => {
    const slow = Object.entries(seconds).map(([app, s]) => [`rollout:job-alerts-${app}`, s]);
    const run = deploy({ slow: Object.fromEntries(slow) });
    expect(run.status, run.output).toBe(message ? 1 : 0);
    const calls = run.calls.filter((c) => c.label.startsWith('rollout:'));
    for (const { at, args } of calls) {
      const limit = Number(/--timeout[= ](\d+)s/.exec(args.join(' '))?.[1]);
      expect(limit, 'kubectl reads 0s as no limit').toBeGreaterThan(0);
      expect(limit).toBeLessThanOrEqual(300 - (at - calls[0]!.at));
    }
    if (!message) return;
    expect(run.labels).not.toContain('healthz');
    expect(run.output).toMatch(message);
  });

  it('AC-4: a /healthz that hangs stops the deploy after 60 s in total', () => {
    const run = deploy({ slow: { healthz: 999 } });
    expect(run.status, run.output).toBe(1);
    expect(run.output).toContain('/healthz');
    const waited = run.end - run.call('healthz').at;
    expect(waited).toBeGreaterThanOrEqual(50);
    expect(waited).toBeLessThanOrEqual(60);
  });

  it('AC-4: Kubernetes ends the migration Job after 300 seconds', () => {
    expect(docs('jobs/migrate.yaml')[0]).toMatchObject({ spec: { activeDeadlineSeconds: 300 } });
  });

  it.each([...NOT_COUNTED, ...DEV_ONLY])('AC-6: a change to %s is nothing to deploy', (file) => {
    expect(since([file])).toBe(false);
  });

  it.each(PATHS)('AC-6: a change under %s deploys, also after a later docs commit', (path) => {
    const isDir = fs.statSync(join(REPO_ROOT, path)).isDirectory();
    expect(since([isDir ? `${path}/new.yaml` : path], ['docs/later.md'])).toBe(true);
  });

  it('AC-6: the counted paths hold every app and all that the Dockerfile copies', () => {
    const dockerfile = fs.readFileSync(join(REPO_ROOT, 'Dockerfile'), 'utf8');
    const copied = [...dockerfile.matchAll(/^COPY (?!--)(.+) \S+$/gm)].flatMap((m) => words(m[1]!));
    const apps = names.map((name) => name.replace('job-alerts-', 'apps/'));
    expect(copied).toContain('apps/web');
    for (const source of [...apps, ...copied.filter((file) => !DEV_ONLY.includes(file))]) {
      const covered = PATHS.some((path) => source === path || source.startsWith(`${path}/`));
      expect(covered, source).toBe(true);
    }
  });

  it('AC-6: a file moved out of a counted path deploys', () => {
    const moved = needed(({ a, git }) => {
      git('mv', 'apps/api/src/main.ts', 'moved.md');
      git('commit', '-q', '--no-verify', '-m', 'move');
      return [{ sha: a }];
    });
    expect(moved).toBe(true);
  });

  it('AC-6: a commit older than the deployed one is nothing to deploy', () => {
    const older = needed(({ commit, git }) => {
      const later = commit('apps/api/src/main.ts');
      git('switch', '-q', '--detach', 'HEAD^');
      return [{ sha: later }];
    });
    expect(older).toBe(false);
  });

  it.each([
    ['failed or was rejected', ['failure', 'in_progress', 'waiting']],
    ['errored', ['error', 'in_progress']],
    ['is waiting for approval', ['waiting']],
    ['is running', ['in_progress', 'waiting']],
    ['has no status yet', []],
  ])('AC-7: a newest deployment that %s deploys again, even for docs', (_, states) => {
    const again = needed(({ a, commit }) => {
      const b = commit('apps/api/src/main.ts');
      commit('docs/c.md');
      return [
        { sha: a, id: 1, day: 1 },
        { sha: b, id: 2, day: 2, states },
      ];
    });
    expect(again).toBe(true);
  });

  it.each([
    ['failed', true],
    ['never got a deployment', false],
  ])('AC-7: C reverts B, which %s: deploys', (_, listed) => {
    const reverted = needed(({ a, commit, git }) => {
      const b = commit('apps/api/src/main.ts');
      git('revert', '--no-edit', 'HEAD');
      const failed = { sha: b, id: 2, day: 2, states: ['failure'] };
      return [{ sha: a }, ...(listed ? [failed] : [])];
    });
    expect(reverted).toBe(true);
  });

  it.each([
    ['by creation time', { id: 9, day: 1 }, { id: 2, day: 2 }],
    ['by id at the same time', { id: 1, day: 1 }, { id: 2, day: 1 }],
  ])('AC-7: takes the newest deployment %s, in any order', (_, older, newest) => {
    for (const [last, before, expected] of [
      [['failure'], SUCCESS, true],
      [SUCCESS, ['failure'], false],
    ] as const) {
      for (const reversed of [false, true]) {
        const answer = needed(({ a, commit }) => {
          commit('docs/c.md');
          const list = [
            { sha: a, ...older, states: [...before] },
            { sha: a, ...newest, states: [...last] },
          ];
          return reversed ? list.reverse() : list;
        });
        expect(answer, `newest ${last[0]}, reversed ${reversed}`).toBe(expected);
      }
    }
  });

  it.each([
    ['there is no deployment', () => []],
    ['the deployed commit is unknown', () => [{ sha: 'a'.repeat(64) }]],
  ])('AC-7: deploys when %s', (_, deployed) => {
    expect(needed(deployed)).toBe(true);
  });

  it.each([{ fail: 'list' }, { fail: 'statuses' }, { garble: 'list' }, { garble: 'statuses' }])(
    'AC-7: deploys when an API call goes wrong (%j)',
    (broken) => {
      expect(needed(({ a }) => [{ sha: a }], broken)).toBe(true);
    },
  );

  it('AC-6: the changed job reads deployments and runs the script on a push to main', () => {
    const job = workflow().jobs.changed;
    expect(job, 'images.yml has a changed job').toBeDefined();
    const condition = String(job!.if);
    expect(evaluate(condition, pushes[0]!)).toBe(true);
    expect(evaluate(condition, event('pull_request', 'refs/pull/1/merge'))).toBe(false);
    expect(job!.permissions).toEqual({ contents: 'read', deployments: 'read' });
    const checkout = job!.steps.find((s) => s.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with).toMatchObject({ 'fetch-depth': 0 });
    const step = job!.steps.find((s) => s.run?.includes(NEEDED));
    expect(step?.env?.GH_TOKEN).toMatch(/\$\{\{ *(github\.token|secrets\.GITHUB_TOKEN) *\}\}/);
    expect(job!.outputs?.needed).toBe(`\${{ steps.${step?.id}.outputs.needed }}`);
    expect(fs.statSync(join(REPO_ROOT, NEEDED)).mode & 0o111, 'executable').not.toBe(0);
  });

  it.each([
    ['true', true],
    ['', true],
    ['false', false],
  ])('AC-6: deploy needs changed, and with needed=%j it runs: %s', (value, runs) => {
    const job = deployJob();
    expect([job.needs].flat()).toEqual(expect.arrayContaining(['changed', 'publish']));
    const condition = String(job.if).replace(/^\s*\$\{\{(.*)\}\}\s*$/s, '$1');
    const context = { ...pushes[0]!, needs: { changed: { outputs: { needed: value } } } };
    expect(Boolean(evaluate(condition, context))).toBe(runs);
  });

  it('AC-8: the runbook breaks the worker rollout on purpose and undoes it', () => {
    const section = fs
      .readFileSync(join(REPO_ROOT, 'deploy/k8s/README.md'), 'utf8')
      .replace(/\\\n\s*/g, '')
      .split('\n## ')
      .find((part) => part.includes('set image'));
    expect(section, 'a section that sets the worker image').toBeDefined();
    const steps = [
      /set image deploy(ment)?\/job-alerts-worker worker=\S*job-alerts-worker:\S+/,
      /rollout status deploy(ment)?\/job-alerts-worker/,
      /rollout undo deploy(ment)?\/job-alerts-worker/,
    ].map((step) => section!.search(step));
    expect(steps).not.toContain(-1);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(section).toMatch(/get pods/);
    expect(section).toContain('https://jobs.samuelbush.me/healthz');
    const setup = fs.readFileSync(join(REPO_ROOT, 'docs/setup.md'), 'utf8');
    expect(setup).toMatch(/^\| *`auto-deploy` *\| *AC-8 *\|/m);
  });
});
