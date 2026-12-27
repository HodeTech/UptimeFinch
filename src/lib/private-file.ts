import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { isAbsolute } from 'node:path';

// Read and validate the same descriptor. A collector may use a root-owned
// group-readable file, but its own private files must remain owner-only.
export function privateFile(path: string, maxBytes: number, collector = false) {
  if (!isAbsolute(path) || !constants.O_NOFOLLOW) throw new Error('Invalid credential path');
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const file = fstatSync(fd);
    const grouped = collector && file.uid === 0 && file.gid === process.getgid?.();
    if (!file.isFile() || file.nlink !== 1 || (file.uid !== 0 && file.uid !== process.getuid?.()) ||
        (file.mode & (grouped ? 0o7137 : 0o7177)) || file.size < 1 || file.size > maxBytes)
      throw new Error('Invalid credential file');
    const data = Buffer.alloc(file.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const length = readSync(fd, data, offset, data.length - offset, null);
      if (!length) break;
      offset += length;
    }
    if (offset !== file.size) throw new Error('Credential changed');
    return data.subarray(0, offset);
  } finally {
    closeSync(fd);
  }
}
