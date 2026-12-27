// `node packages/harness/src/bin/commit-subject.ts --file <path> | --title <text>`: is the commit
// subject or PR title well formed (src/commit-subject.ts)?
import { commitSubject } from '../commit-subject.ts';

const result = commitSubject(process.argv.slice(2));
process.stderr.write(result.stderr);
process.exitCode = result.code;
