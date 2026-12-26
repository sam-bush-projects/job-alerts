// Stub `gh api` for the last step of job `fix`, over the state in STUB_STATE, which also records
// each request.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const state = JSON.parse(readFileSync(process.env.STUB_STATE, 'utf8'));
const save = () => writeFileSync(process.env.STUB_STATE, JSON.stringify(state));
function fail(why) {
  process.stderr.write(`gh: ${why} (HTTP 404)\n`);
  process.exit(1);
}
if (args[0] !== 'api') fail(`only \`gh api\` is stubbed, not ${args.join(' ')}`);
if (process.env.GH_TOKEN !== 'stub') fail('GH_TOKEN is not the job token');

const fields = {};
let url = '';
let method, input, jq, paginate, slurp;
for (let i = 1; i < args.length; i++) {
  const [flag, inline] = args[i].startsWith('--') ? args[i].split(/=(.*)/s) : [args[i]];
  const next = () => inline ?? args[++i];
  if (flag === '-X' || flag === '--method') method = next();
  else if (['-f', '-F', '--field', '--raw-field'].includes(flag)) {
    const [key, raw] = next().split(/=(.*)/s);
    const fromFile = (flag === '-F' || flag === '--field') && raw.startsWith('@');
    const value = fromFile ? readFileSync(raw === '@-' ? 0 : raw.slice(1), 'utf8') : raw;
    if (key.endsWith('[]')) (fields[key.slice(0, -2)] ??= []).push(value);
    else fields[key] = value;
  } else if (flag === '--input') input = next();
  else if (flag === '-q' || flag === '--jq') jq = next();
  else if (flag === '-H' || flag === '--header') next();
  else if (flag === '--paginate') paginate = true;
  else if (flag === '--slurp') slurp = true;
  else if (/^\/?repos\//.test(flag)) url = args[i].replace(/^\//, '');
}
const body = input ? JSON.parse(readFileSync(input === '-' ? 0 : input, 'utf8')) : fields;
method ??= input || Object.keys(fields).length ? 'POST' : 'GET';
state.calls.push({ method, url, body });
save();

const print = (data) => {
  const text = JSON.stringify(data);
  process.stdout.write(jq ? execFileSync('jq', ['-rc', jq], { input: text }) : text);
};
const [route, query] = url.split('?');
const path = decodeURIComponent(route).replace('repos/o/r/', '');
const id = Number(/^issues\/comments\/(\d+)$/.exec(path)?.[1]);
if (method === 'GET' && path === `compare/${state.main}...claude/pr-1`) {
  if (state.compare === 'fail') fail('compare failed');
  print({
    status: state.contains ? 'ahead' : 'diverged',
    behind_by: state.contains ? 0 : 1,
    merge_base_commit: { sha: state.contains ? state.main : '0'.repeat(64) },
  });
} else if (method === 'GET' && path === 'issues/1/comments') {
  const params = new URLSearchParams(query);
  const size = Number(params.get('per_page') ?? fields.per_page ?? 30);
  const pages = [];
  for (let i = 0; i < state.comments.length; i += size)
    pages.push(state.comments.slice(i, i + size));
  if (!paginate) print(pages[Number(params.get('page') ?? 1) - 1] ?? []);
  else if (slurp) print(pages);
  else if (jq) pages.forEach(print);
  else print(state.comments);
} else if (method === 'POST' && path === 'issues/1/comments') {
  const user = { login: 'github-actions[bot]' };
  const comment = { id: 500 + state.comments.length, body: body.body, user };
  state.comments.push(comment);
  save();
  print(comment);
} else if (method === 'PATCH' && state.comments.some((c) => c.id === id)) {
  state.comments.find((c) => c.id === id).body = body.body;
  save();
  print({ id });
} else if (method === 'POST' && path === 'issues/1/labels') {
  state.labels.push(...[body.labels ?? body].flat());
  save();
  print([]);
} else fail(`unexpected request ${method} ${url}`);
