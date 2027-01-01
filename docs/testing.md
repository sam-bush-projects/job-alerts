# Testing

How to test a change at the right level. Spec: [`test-pyramid`](specs/test-pyramid.md).

## Tiers

| Tier        | Files                           | Command         | Runs in                         | May use                                        |
| ----------- | ------------------------------- | --------------- | ------------------------------- | ---------------------------------------------- |
| Unit        | `*.test.ts(x)` next to the code | `pnpm test`     | `pnpm check`, pre-commit and CI | Mocks only. No network, DB, Redis or real time |
| Fixture     | `*.test.ts` that load a fixture | `pnpm test`     | `pnpm check`, pre-commit and CI | Files in `test-fixtures/`. No network          |
| Integration | `*.int.test.ts`                 | `pnpm test:int` | CI `integration` job            | Local Postgres and Redis (Docker)              |
| End-to-end  | `e2e/**/*.e2e.ts` (Playwright)  | `pnpm test:e2e` | CI `e2e` job                    | A local web app with a mocked or seeded API    |

Pick the lowest tier that can prove the acceptance criterion. Most criteria are unit or fixture tests. Use integration tests for behaviour that depends on real Postgres or Redis, such as unique constraints or BullMQ retries. Use end-to-end tests only for focused user flows: sign-in, add a watch, pause and delete.

Narrowest first:

```bash
pnpm exec vitest run packages/test-utils/src/fixtures.test.ts   # one file
pnpm exec vitest run --project worker                          # one package
pnpm test                                                      # unit + fixture tiers
pnpm test:int                                                  # needs docker compose up -d --wait (Postgres + Redis)
pnpm exec playwright install chromium                          # once per machine
pnpm test:e2e                                                  # Playwright
```

Playwright builds the web app and serves it on port 3100, so a running `pnpm dev` isn't used. The build has no API rewrites: a test mocks each request with `page.route`.

In a cloud session, the preinstalled Chromium is another build than the repo's Playwright expects. Use a temporary config outside the repository that spreads `playwright.config.ts` and sets `use.launchOptions.executablePath` to `/opt/pw-browsers/chromium`, `testDir` to the absolute path of `e2e/`, and `webServer.cwd` to the repository root. Run it with `pnpm exec playwright test -c <config>`.

## Integration tests

1. `cp .env.example .env` (once), then `docker compose up -d --wait`.
2. `pnpm test:int`. A global setup (`vitest.int.setup.ts`) drops and recreates a separate database named `<dev database>_test`, runs the migrations on it, and hands its URL to tests with `inject('databaseUrl')` (also `inject('devDatabaseName')` and `inject('redisUrl')`). It never touches the dev database named in `.env`.
3. The container Postgres listens on host port 5433, so a Postgres installed locally on 5432 doesn't clash. Set `POSTGRES_PORT` (and the port in `DATABASE_URL`) to change it.
4. In a cloud session without Docker, start the installed Postgres 16 and Redis, create a stand-in `uuidv7()` function in `template1` (built in only from Postgres 18; it must return version-7 UUIDs, which tests check), and set `DATABASE_URL` and `REDIS_URL` in the environment. CI still runs Postgres 18.

## No network in unit and fixture tests

The root `vitest.config.ts` loads a network guard (`packages/test-utils/src/network-guard.ts`) before every unit and fixture test. Any `fetch`, HTTP request or TCP connection to a host other than `localhost` or `127.0.0.1` throws `NetworkAccessBlockedError`. If you hit it, mock the call (for example `vi.stubGlobal('fetch', …)`) or load a fixture. Don't work around the guard. Integration tests run without it, so they can reach local Docker services.

Each package is its own Vitest project, found automatically under `apps/*` and `packages/*`. It inherits the root config. Unit tests and their setup hooks get 30 seconds each there (`testTimeout`, `hookTimeout`), because many harness tests start `git`, `sh` or `node`, and the first start of a program on a CI runner can take longer than Vitest's defaults (5 s for a test, 10 s for a hook). Don't set a shorter limit on a test that starts a process, and give the process itself (`timeout` in `spawnSync`) at least 20 s. A file that needs a browser-like environment can opt in with a `// @vitest-environment jsdom` comment at the top.

## Guards and filters

Code that refuses or filters (an address guard, a hook, a keyword exclusion, an input schema) needs both kinds of test: what it must refuse, and what it must let through. A guard that refuses everything passes every refusal test. The first address guard refused all public IPv4 addresses, and only a live run showed it (#44). Name an ordinary, real-world value in the "lets through" test, such as a public IP address.

Decide how far a check goes before you write it. For one that prevents accidents and is not a security boundary, cover the forms that this repo, an agent or a real PR produces. Refuse input it can't read for certain, or list it as a known gap; don't add a rule for each rare form. If it must read a real format such as Markdown, compare it with a real parser on random input before it merges, or use that parser. The parser of the PR review lines came from the template, and most of its later gaps were found that way (#179 to #224).

## Tests that need git

A test that needs git makes its own temporary repository (`git init`), with an environment that has no `GIT_*` variables: git sets `GIT_DIR` and `GIT_INDEX_FILE` for hooks, so without that the test acts on the real repository, and only under `git commit`. It never depends on this checkout's history or branches, which differ in CI, a worktree and a cloud clone. The exception is a check of this repo's own tracked files, such as the credential scan.

To try `deploy/k8s/backup/upload.sh` with the real rclone and no bucket, set `RCLONE_CONFIG_R2_TYPE=alias`, `RCLONE_CONFIG_R2_REMOTE` to a local folder and `BUCKET` to a folder in it, and run it where a `backup.dump` is.

## Career-page fixtures

Saved pages live in `test-fixtures/careers-pages/<slug>/`:

| File            | Contents                                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------------------------- |
| `fixture.json`  | `source`, `url`, `capturedAt`, `contentType`, `strategy`, optional `notes`                                  |
| `page.html`     | The saved response body (`page.json` when `contentType` is JSON)                                            |
| `expected.json` | `{ "postings": [{ "title", "url" }] }`: what a correct extractor returns, in page order, with absolute URLs |

- `source`: `synthetic` (hand-written, `example.com` URLs) or `captured` (saved from a real page, real URL kept).
- `strategy`: the extraction strategy that should handle the page first: `json-feed`, `schema-org` or `css-selectors`.
- A `json-feed` fixture's `url` is the feed address, because `extract` picks that strategy by address.
- Slugs are kebab-case. Captured pages are named after the site, for example `acme-greenhouse`.

Load them in tests through `@job-alerts/test-utils`:

```ts
import { listFixtures, loadFixture } from '@job-alerts/test-utils';

const page = loadFixture('synthetic-css-job-list');
const result = extract({ body: page.body, url: page.meta.url, contentType: page.meta.contentType });
expect(result.ok && result.postings.map(({ title, url }) => ({ title, url }))).toEqual(
  page.expected,
);
```

`packages/test-utils/src/fixtures.test.ts` checks every fixture directory in `pnpm check`. A missing file, invalid metadata, a body that doesn't match `contentType`, or an expected posting without a title or an absolute URL fails the check and names the fixture.

### Adding a fixture

1. Create the directory with all three files. Don't hand-edit a captured `page.html` or `page.json` (not even to format it; Prettier skips `test-fixtures/`) except to remove personal data, and say so in `notes`.
2. Write `expected.json` by reading the page, not by running the extractor. The fixture is only useful if it is independent of the code under test.
3. Run `pnpm exec vitest run packages/test-utils` to validate it.

Capturing a real page means a live request. Check the site's terms and `robots.txt` first. Capture with `pnpm fixture:capture <url> <name> <strategy>` (needs `BOT_INFO_URL`, see `.env.example`). It fetches through the worker's `fetchPage`, so it obeys the same robots.txt, User-Agent and rate-limit rules, and writes `page.html`, `fixture.json` and a stub `expected.json` with no postings (an existing `expected.json` is kept). With the strategy `json-feed`, give it the feed address: it asks for JSON and writes `page.json` instead. Then write `expected.json` by reading the page or feed.

### Fixing a parser

1. Add or refresh the fixture for the broken page. For a refresh, update `capturedAt` and `expected.json`.
2. Write a failing extractor test that loads it.
3. Fix the parser until the test passes, then run `pnpm check`. Every other fixture must still pass.

Never point a test at a live URL to debug a parser.
