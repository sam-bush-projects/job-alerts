// Stub `gh api` for both shell steps of pr-conflicts.yml: lists the open PRs and their comments
// (through the real jq, for --jq) and records each write.
import { execFileSync } from 'node:child_process';
import { fail, load, save } from './state.js';

const args = process.argv.slice(2);
const state = load();
if (args[0] !== 'api') fail(state, `only \`gh api\` is stubbed, not ${args.join(' ')}`);
if (process.env.GH_TOKEN !== 'stub') fail(state, 'GH_TOKEN is not the job token');

const fields = {};
let url = '';
let method, jq;
for (let i = 1; i < args.length; i++) {
  const flag = args[i];
  if (flag === '-X' || flag === '--method') method = args[++i];
  else if (flag === '-f' || flag === '-F') {
    const [key, value] = args[++i].split(/=(.*)/s);
    fields[key] = value;
  } else if (flag === '-q' || flag === '--jq') jq = args[++i];
  else if (flag.startsWith('repos/')) url = flag;
  else if (flag !== '--paginate') fail(state, `unexpected argument ${flag}`);
}
method ??= Object.keys(fields).length ? 'POST' : 'GET';

const print = (data) => {
  const text = JSON.stringify(data);
  process.stdout.write(jq ? execFileSync('jq', ['-r', jq], { input: text }) : text);
};
const path = url.split('?')[0].replace(`repos/${process.env.GITHUB_REPOSITORY}/`, '');
const number = /^issues\/(\d+)\/comments$/.exec(path)?.[1];

if (method === 'GET' && path === 'pulls') print(state.open.map((n) => ({ number: n })));
else if (method === 'GET' && number) print(state.comments[number] ?? []);
else if (
  (method === 'POST' && number) ||
  (method === 'PATCH' && /^issues\/comments\/\d+$/.test(path))
) {
  state.writes.push({ method, path, body: fields.body });
  save(state);
  print({ id: 1 });
} else fail(state, `unexpected request ${method} ${url}`);
