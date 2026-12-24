import { readFileSync } from 'node:fs';
import { BlockList, isIPv4 } from 'node:net';
import { parseStrictJson } from '../src/lib/strict-json.ts';
import { channel, gateway, type Identity } from '../src/collector/channel.ts';
import { collect, exportTraffic } from '../src/collector/collect.ts';
import type { TargetPolicy } from '../src/release/monitoring/types.ts';

interface Job extends Identity {
  target: TargetPolicy;
  bearer: string;
  address: string;
  region: 'a' | 'b';
}
async function main() {
  const [command, file] = process.argv.slice(2);
  if (!file || !file.startsWith('/')) throw new Error();
  const settings = parseStrictJson(readFileSync(file, 'utf8'), 131072, 10);
  if (command === 'gateway') {
    const s = settings as Identity & { listen: string; socket: string };
    const networks = new BlockList();
    networks.addSubnet('10.0.0.0', 8);
    networks.addSubnet('127.0.0.0', 8);
    networks.addSubnet('192.168.0.0', 16);
    networks.addSubnet('172.16.0.0', 12);
    if (
      !isIPv4(s.listen) ||
      !networks.check(s.listen) ||
      !s.socket.startsWith('/') ||
      !s.socket.endsWith('/observations.sock')
    )
      throw new Error();
    gateway(s, s.socket).listen(443, s.listen);
    return;
  }
  if (command === 'traffic') {
    const s = settings as Job;
    if (s.target.source.kind !== 'traffic') throw new Error();
    let input = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) {
      input += chunk;
      if (input.length > 8192) throw new Error();
    }
    const result = await exportTraffic(
      s.target,
      parseStrictJson(input, 8192, 8),
      channel(s, s.target.source.producer)
    );
    console.log(result);
    if (result === 'inactive') process.exitCode = 2;
    return;
  }
  if (command !== 'check' || !Array.isArray(settings) || !settings.length || settings.length > 20)
    throw new Error();
  const jobs = settings as Job[];
  if (new Set(jobs.map((j) => j.region)).size !== 1) throw new Error();
  const results = await Promise.allSettled(
    jobs.map(async (j) => {
      const s = j.target.source;
      if (s.kind !== 'probe' || !['a', 'b'].includes(j.region)) throw new Error();
      return collect(j.target, j.region, j.address, channel(j, s.producers[j.region]));
    })
  );
  const failed = results.filter((r) => r.status === 'rejected' || r.value === 'missed').length;
  console.log(JSON.stringify({ jobs: jobs.length, failed }));
  if (failed) process.exitCode = 1;
}
main().catch(() => {
  console.error('Monitoring task failed. Check scope, time, private channel and credentials.');
  process.exitCode = 1;
});
