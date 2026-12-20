import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const result = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', '--test',
  '--test-reporter=tap', '--test-name-pattern=education traffic|LearnStack partial loss|retirement withdraws',
  'tests/learnstack.test.ts', 'tests/publication.test.ts'], { encoding: 'utf8' });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
assert.equal(result.status, 0);
assert.match(result.stdout, /^# pass 4$/mu, 'All four education and retirement scenarios must run.');
assert.match(result.stdout, /^# skipped 0$/mu);
