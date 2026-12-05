/**
 * The account that posts: the login GitHub's GraphQL query `viewer` gives
 * for the token `gh` uses on a host (TD5 and the two accounts in the design
 * of the review that approves). It is the one GraphQL call of the engine.
 */
import { z } from 'zod';
import { GitHubCallError } from './errors.ts';
import { rateLimitOf, runGhApi, type Gh, type RateLimit } from './gh.ts';

/** The query that names the account of the token. */
export const viewerQuery = 'query { viewer { login } }';

/** The longest login the engine takes, as the ledger records it. */
const maxLoginLength = 100;

/**
 * What the call that reads the posting account gave: the account's login;
 * no name, when GitHub answered and the same call gets the same answer
 * again (an answer of success with no login, or with an error that is no
 * rate limit, or a status of 400 to 499 that is no rate limit), with what
 * GitHub said; or a rate limit, with the time to wait. Each other result,
 * `gh` missing, no account, a timeout, no answer or a status of 500 or
 * more, throws `GitHubCallError`.
 */
export type ViewerResult =
  | { readonly kind: 'named'; readonly login: string }
  | { readonly kind: 'unnamed'; readonly detail: string }
  | { readonly kind: 'rate-limited'; readonly limit: RateLimit; readonly detail: string };

const viewerSchema = z.object({ data: z.object({ viewer: z.object({ login: z.string() }).nullable() }).nullable().optional(), errors: z.array(z.unknown()).optional() });

/** GitHub's words for the `errors` of a GraphQL body, or null for none. */
function errorsOf(body: unknown): string | null {
  const read = viewerSchema.safeParse(body);
  const errors = read.success ? read.data.errors : undefined;
  if (errors === undefined || errors.length === 0) return null;
  return errors.map((error) => (typeof error === 'object' && error !== null && typeof (error as { message?: unknown }).message === 'string' ? (error as { message: string }).message : JSON.stringify(error))).join('; ');
}

/** The login a GraphQL body gives for `viewer`, or null when it gives none the engine takes. */
function loginOf(body: unknown): string | null {
  const read = viewerSchema.safeParse(body);
  const login = read.success ? (read.data.data?.viewer?.login ?? null) : null;
  return login === null || login === '' || login.length > maxLoginLength ? null : login;
}

/** Read the posting account on `host`, the host the run recorded. */
export function readViewer(gh: Gh, host: string): ViewerResult {
  const what = 'reading the account that posts';
  const result = runGhApi(gh, { endpoint: 'graphql', method: 'POST', hostname: host, input: { query: viewerQuery } });
  if ((result.kind !== 'answer' && result.kind !== 'error-after-answer') || result.status >= 500) throw new GitHubCallError(what, result);
  const answered = result;
  const body = answered.bodies[0];
  const errors = errorsOf(body);
  if (answered.status >= 200 && answered.status < 300 && answered.kind === 'answer' && errors === null) {
    const login = loginOf(body);
    return login === null ? { kind: 'unnamed', detail: 'GitHub gave no login for the account of the token' } : { kind: 'named', login };
  }
  const said = answered.kind === 'answer' ? (answered.message ?? errors) : (errors ?? answered.detail);
  const detail = `GitHub answered ${String(answered.status)}${said === null ? '' : `: ${said}`}`;
  const limit = rateLimitOf(answered.headers);
  if (limit !== null) return { kind: 'rate-limited', limit, detail };
  if (answered.status >= 300 && answered.status < 400) throw new GitHubCallError(what, result);
  return { kind: 'unnamed', detail };
}
