/** The namer alone gets a temporary index. The durable inputs are the
 * documents in evidence and their ordered references in related.context. */
import { isUtf8 } from 'node:buffer';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { contextLimitsV1 as limits, type ContextCause, type RelatedContext } from '../checkpoint/events.ts';
import { contextDocuments, type RelatedState } from '../checkpoint/related-state.ts';
import type { EvidenceStore } from '../evidence/store.ts';
import { findCommit, getCommit, type RelatedFetchContext } from './fetch.ts';
import type { RelatedGit } from './git.ts';
import { comparePaths, documentPath, markdownPath } from './paths.ts';
import { storePath } from './store.ts';

type Failure = { cause: ContextCause; detail: string };
type Selection = Failure | { documents: RelatedContext['documents'] };

const overflow = (unit: string, limit: number, observed: number): Failure => ({
  cause: 'document-limit', detail: `Limit of ${String(limit)} ${unit} exceeded (at least ${String(observed)})`,
});

/** A reader that stops git early gets a successful outcome. Keep the
 * overflow separately so a prefix can never pass for a whole listing. */
async function read(git: RelatedGit, store: string, args: string[], limit: number, input?: Buffer): Promise<Buffer | Failure> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  const outcome = await git.stream(store, args, (chunk) => {
    bytes += chunk.length;
    if (bytes > limit) return true;
    chunks.push(chunk);
    return false;
  }, undefined, input);
  if (bytes > limit) return overflow(args[0] === 'ls-tree' ? 'tree listing bytes' : 'blob bytes', limit, bytes);
  if (outcome.timedOut) return { cause: 'timeout', detail: `git ${args[0]!} timed out` };
  if (!outcome.ok) return { cause: 'read-failed', detail: `git ${args[0]!} failed` };
  return Buffer.concat(chunks);
}

interface Selected {
  path: string;
  id: string;
  number: number;
}

function select(listing: Buffer): Selected[] | Failure {
  const files: Selected[] = [];
  let number = 0;
  for (let start = 0; start < listing.length;) {
    number++;
    const end = listing.indexOf(0, start);
    const record = listing.subarray(start, end);
    const tab = record.indexOf(9);
    if (end < 0 || tab < 0) return { cause: 'read-failed', detail: 'git ls-tree returned an incomplete record' };
    start = end + 1;
    const header = record.subarray(0, tab).toString('latin1');
    if (!header.startsWith('100')) continue;
    const raw = record.subarray(tab + 1);
    if (!markdownPath(raw.toString('latin1'))) continue;
    const path = raw.toString('utf8');
    if (!isUtf8(raw) || !documentPath(path)) return { cause: 'invalid-document', detail: `Invalid path at tree entry ${String(number)}` };
    const match = /^100[0-7]{3} blob ([0-9a-f]{40})$/.exec(header);
    if (!match) return { cause: 'read-failed', detail: 'git ls-tree did not give the blob' };
    files.push({ path, id: match[1]!, number });
    if (files.length > limits.documents) return overflow('documents', limits.documents, files.length);
  }
  if (!files.length) return { cause: 'no-documents', detail: 'No tracked Markdown files' };
  return files.sort((a, b) => comparePaths(a.path, b.path));
}

export async function freezeDocuments(git: RelatedGit, store: string, commit: string, evidence: EvidenceStore): Promise<Selection> {
  const listing = await read(git, store, ['ls-tree', '-r', '-z', commit], limits.listing);
  if (!Buffer.isBuffer(listing)) return listing;
  const files = select(listing);
  if (!Array.isArray(files)) return files;
  const ids = [...new Set(files.map(({ id }) => id))];
  const metadata = await read(git, store, ['cat-file', '--batch-check'], ids.length * 80, Buffer.from(ids.join('\n') + '\n'));
  if (!Buffer.isBuffer(metadata)) return metadata;
  const records = metadata.toString('latin1').split('\n');
  if (records.pop() !== '' || records.length !== ids.length) return { cause: 'read-failed', detail: 'git cat-file returned incomplete sizes' };
  const sizes = new Map<string, number>();
  for (const [index, record] of records.entries()) {
    const match = /^([0-9a-f]{40}) blob ([0-9]+)$/.exec(record);
    const size = Number(match?.[2]);
    if (match?.[1] !== ids[index] || !Number.isSafeInteger(size)) return { cause: 'read-failed', detail: 'git cat-file returned an invalid size' };
    sizes.set(ids[index]!, size);
  }
  let total = 0;
  for (const { id } of files) {
    total += sizes.get(id)!;
    if (total > limits.bytes) return overflow('document bytes', limits.bytes, total);
  }
  const blobs = new Map<string, Buffer>();
  for (const { path, id, number } of files) {
    if (blobs.has(id)) continue;
    const size = sizes.get(id)!;
    const bytes = await read(git, store, ['cat-file', 'blob', id], size);
    if (!Buffer.isBuffer(bytes)) return bytes;
    if (bytes.length !== size) return { cause: 'read-failed', detail: 'git cat-file returned an incomplete blob' };
    const invalid = !isUtf8(bytes) || bytes.includes(0) ? 'Expected UTF-8 text without NUL'
      : /^version https:\/\/(?:git-lfs\.github\.com\/spec\/v1|hawser\.github\.com\/spec\/v1|git-media\.io\/v\/2)\r?\n(?:ext-[0-9]+-[a-zA-Z0-9.-]+ sha256:[0-9a-f]{64}\r?\n)*oid sha256:[0-9a-f]{64}\r?\nsize [0-9]+(?:\r?\n)?$/.test(bytes.toString('utf8')) ? 'Git LFS pointer' : null;
    if (invalid !== null) {
      const where = path.length <= 240 && /^[\p{L}\p{N}._ /-]+$/u.test(path) ? path : `tree entry ${String(number)}`;
      return { cause: 'invalid-document', detail: `${invalid} in ${where}` };
    }
    blobs.set(id, bytes);
  }
  const artifacts = new Map([...blobs].map(([id, bytes]) => [id, evidence.put(bytes)]));
  return { documents: files.map(({ path, id }) => ({ path, blob: artifacts.get(id)! })) };
}

export async function prepareContext(context: RelatedFetchContext, repository: string, position: number, evidence: EvidenceStore, startedAt = context.now()): Promise<RelatedContext> {
  const result: RelatedContext = { repository, position, startedAt, endedAt: '', commit: null, by: null, from: null, documents: [], cause: null, detail: null };
  const finish = (fields: Selection): RelatedContext => ({ ...result, ...fields, endedAt: context.now() });
  // Diagnostics of helpers and mirrors can include paths and credentials
  // in arbitrary forms. Only record the operation and the cause here.
  const found = await findCommit(context, repository, null);
  if (found.kind === 'cause') {
    const cause = found.cause === 'timeout' || found.cause === 'unresolved' ? found.cause : 'unreachable';
    return finish({ cause, detail: cause === 'unresolved' ? 'The remote gave no default HEAD' : `Default branch lookup failed (${cause})` });
  }
  result.commit = found.commit;
  result.by = found.by === 'local' ? 'local' : 'remote';
  const got = await getCommit(context, repository, found.commit);
  if (got.kind === 'cause') {
    const cause = got.cause === 'timeout' || got.cause === 'not-found' ? got.cause : 'unreachable';
    return finish({ cause, detail: `Could not obtain the resolved HEAD (${cause})` });
  }
  result.from = got.kind === 'stored' ? 'store' : got.from;
  return finish(await freezeDocuments(context.git, storePath(context.checkpointRoot, repository), found.commit, evidence));
}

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
