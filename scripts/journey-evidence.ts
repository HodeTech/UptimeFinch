import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { worksheet, checkReadback } from '../src/journey/readback.ts';
import { assess, register } from '../src/journey/qualification.ts';

const revision = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const readback = process.argv[2] === '--readback';
const summary = process.argv[2] === '--summary';
const args = process.argv.slice(readback || summary ? 3 : 2);
try {
  if (execFileSync('/usr/bin/git', ['status', '--porcelain'], { encoding: 'utf8' }).trim())
    throw new Error('Dirty worktree');
  if (args.length > 1 || (summary && args[0] === '--template'))
    throw new Error('Expected one evidence file or --template');
  if (args[0] === '--template')
    console.log(JSON.stringify(readback ? worksheet(revision) : register(revision), null, 2));
  else {
    const path = args[0];
    if (path) {
      const stat = statSync(path);
      if (!stat.isFile() || stat.size > 128 * 1024) throw new Error('Expected a regular evidence file up to 128 KiB');
    }
    const input = path ? new TextDecoder('utf8', { fatal: true }).decode(readFileSync(path)) : '[]';
    if (readback) console.log(JSON.stringify(checkReadback(input, revision, Date.now()), null, 2));
    else {
      const result = assess(revision, Date.now(), input);
      if (summary) {
        console.log('Revision', revision);
        console.log('Task    Outstanding   First exception or next review');
        for (const task of result.roadmap) {
          const counts = (task.outstanding + '/' + task.total).padEnd(12);
          const first = task.next ? task.next.gate + ' (' + task.next.reason + ')' : task.state;
          console.log(task.id, counts, first, task.blockedBy ? '· waiting for ' + task.blockedBy : '');
        }
        console.log('Independent review required. Opening, mail and collection held.');
      } else console.log(JSON.stringify(result, null, 2));
      if (result.reports.some((s) => s.state === 'held')) process.exitCode = 2;
    }
  }
} catch {
  console.error('Invalid or mismatched evidence. Opening, sending and collection held.');
  process.exitCode = 1;
}
