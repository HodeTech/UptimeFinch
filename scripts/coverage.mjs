import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mergeProcessCovs } from '@bcoe/v8-coverage';
import convert from 'v8-to-istanbul';

// Collect only the generated reports from this run and map tsx offsets to TypeScript.
const root = path.resolve('artifacts/coverage');
fs.mkdirSync(root, { recursive: true });
const output = path.join(root, 'lcov.info');
fs.rmSync(output, { force: true });
const dir = fs.mkdtempSync(path.join(root, 'run-'));
try {
  const tests = spawnSync(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', '--import', 'tsx', '--test', 'tests/*.test.ts'],
    { stdio: 'inherit', env: { ...process.env, NODE_V8_COVERAGE: dir } }
  );
  if (tests.status !== 0) throw new Error('Coverage requires a green suite');
  const maps = new Map();
  const prefix = pathToFileURL(path.resolve('src')).href + '/';
  const runs = fs
    .readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .map((name) => {
      const data = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      const result = data.result.filter((s) => s.url.startsWith(prefix) && /\.(?:ts|mjs)$/u.test(s.url));
      for (const s of result) if (data['source-map-cache']?.[s.url]) maps.set(s.url, data['source-map-cache'][s.url]);
      return { result };
    });
  const records = [];
  for (const { url, functions } of mergeProcessCovs(runs).result) {
    const map = maps.get(url);
    const file = fileURLToPath(url);
    if (file.endsWith('.ts') && !map?.data) throw new Error('Missing source map for ' + url);
    const converter = map?.data
      ? convert(file, 0, {
          source: map.lineLengths.map((n) => 'x'.repeat(n)).join('\n'),
          sourceMap: { sourcemap: map.data },
          originalSource: fs.readFileSync(file, 'utf8'),
        })
      : convert(file, 0);
    await converter.load();
    converter.applyCoverage(functions);
    for (const result of Object.values(converter.toIstanbul())) {
      const lines = Object.entries(result.statementMap).map(([key, s]) => `DA:${s.start.line},${result.s[key]}`);
      records.push(['TN:', 'SF:' + path.relative(process.cwd(), file), ...lines, 'end_of_record'].join('\n'));
    }
  }
  if (!records.length) throw new Error('No application coverage');
  const lines = records
    .join('\n')
    .split('\n')
    .filter((row) => row.startsWith('DA:'));
  const executed = lines.filter((row) => Number(row.split(',')[1]) > 0).length;
  if (!lines.length || executed / lines.length < 0.9) throw new Error('Mapped application line coverage below 90%');
  console.log('Mapped lines', executed, '/', lines.length);
  fs.writeFileSync(output, records.join('\n') + '\n');
  console.log('LCOV files', records.length);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
