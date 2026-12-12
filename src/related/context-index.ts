/** The namer alone gets a temporary index. The durable inputs are the
 * documents in evidence and their ordered references in related.context. */
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { contextDocuments, type RelatedState } from '../checkpoint/related-state.ts';
import type { EvidenceStore } from '../evidence/store.ts';

const indexPath = (root: string, runId: string): string => join(root, 'related', 'indexes', runId + '.jsonl');

export function writeContextIndex(root: string, runId: string, state: RelatedState, evidence: EvidenceStore): string {
  const lines = contextDocuments(state).map(({ blob, ...doc }) => {
    const bytes = evidence.read(blob);
    const preview = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes.subarray(0, 512), { stream: true });
    return JSON.stringify({ ...doc, bytes: bytes.length, evidence: evidence.pathOf(blob), preview, truncated: bytes.length > 512 });
  });
  const path = indexPath(root, runId);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  // The run lock excludes a second writer. A stopped writer may have
  // left its temporary file, even when it never published an index.
  const temporary = path + '.tmp';
  rmSync(temporary, { force: true });
  try {
    writeFileSync(temporary, lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return path;
}

/** Retirement is best effort; publication and evidence errors remain fatal. */
export function removeContextIndex(root: string, runId: string): string[] {
  const path = indexPath(root, runId);
  const failures: string[] = [];
  for (const [target, operation] of [[path, 'context index'], [path + '.tmp', 'temporary context index']] as const) {
    try {
      rmSync(target, { force: true });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const safe = typeof code === 'string' && /^E[A-Z0-9]{1,39}$/.test(code) ? code : 'filesystem error';
      failures.push(`${operation} removal failed (${safe})`);
    }
  }
  return failures;
}
