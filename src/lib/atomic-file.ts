import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function fsyncDirectory(directory: string) {
  const descriptor = fs.openSync(directory, 'r');
  try { fs.fsyncSync(descriptor); } finally { fs.closeSync(descriptor); }
}

export function atomicFile(destination: string, bytes: string): void {
  const directory = path.dirname(destination);
  const temporary = path.join(directory, `.snapshot-${randomUUID()}`);
  const descriptor = fs.openSync(temporary, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(descriptor, bytes, 'utf8');
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(temporary, destination);
    fsyncDirectory(directory);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

