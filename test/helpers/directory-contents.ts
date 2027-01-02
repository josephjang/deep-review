import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { sha256Hex } from '../../src/evidence/store.ts';

/** A file below a directory: its path from there with forward slashes, the digest of its bytes, and when they last changed. */
export interface FileContent {
  readonly path: string;
  readonly sha256: string;
  readonly changedAt: bigint;
}

/** Every file below `directory`, in the order of their paths, so a test can hold that nothing there was written, made or removed. */
export function directoryContents(directory: string): FileContent[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => ({ path: relative(directory, path).replaceAll('\\', '/'), sha256: sha256Hex(readFileSync(path)), changedAt: statSync(path, { bigint: true }).mtimeNs }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}
