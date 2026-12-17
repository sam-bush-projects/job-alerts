// `pnpm slice:size [--base <ref>]`: core lines and specs touched (src/slice-size.ts).
import { sliceSize } from '../slice-size.ts';

const result = sliceSize(process.argv.slice(2), process.cwd());
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.code;
