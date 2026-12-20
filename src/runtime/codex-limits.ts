/**
 * The words with which Codex says that a limit the provider put on the
 * account ended a turn (R1, R2 of the limits of Codex), in one list, and
 * the reset it names after them. Codex reports such a limit as the
 * message of a `turn.failed` event; a retry seconds later cannot pass it,
 * so the engine blocks the phase at the first one rather than spend the
 * unit's attempts (R14 of resumable runs). The list is what the adapter
 * knows: run `4d4382e8` (Codex 0.178.0) gave `You’ve hit your usage
 * limit. ... or try again at Dec 19th, 2026 2:02 PM.`, with the
 * apostrophe U+2019, and the runs of #98 (Codex 0.160.0) gave
 * `exceeded retry limit, last status: 429 Too Many Requests`. Any other
 * message, a quota or a lost stream among them, stays a failure of the
 * worker (NG3 of the limits of Codex).
 */

/** The usage limit of the plan, by its first words: the rest names a web page and a time, which can change (D3). */
const usageLimitPhrase = /\byou(?:'|’)ve hit your usage limit\b/i;

/** A 429, by the HTTP status the provider sent, in whichever sentence and case Codex puts it (D3). */
const rateLimitPhrase = /\b429 Too Many Requests\b/i;

/** Where the reset of the usage limit starts: after `try again at`, in any case. */
const resetStart = /\btry again at /i;

/**
 * The reset itself, read from where `resetStart` ends, up to the end of
 * its sentence: a line's end, or a `.`, `!` or `?` that ends the message
 * or that a capital letter follows. A period that a lowercase letter or a
 * digit follows, as in `Dec. 19th` or `2:02 a.m. tomorrow`, abbreviates
 * and stays in the reset. Case-sensitive, so that `\p{Lu}` reads only a
 * capital letter.
 */
const resetPhrase = /^(?<when>[^\n]*?)(?:[.!?]?\s*$|[.!?]\s+(?=\p{Lu})|\n)/u;

/** A limit Codex reported: which one, its words as given, and the reset they name, or null when they name none. */
export interface CodexLimit {
  /** `usage` for the usage limit of the plan, `rate` for a 429. */
  readonly kind: 'usage' | 'rate';
  readonly text: string;
  readonly reset: string | null;
}

/** The limit the message of a `turn.failed` event names, or null for any other message. The usage limit wins when both are named. */
export function codexLimit(text: string): CodexLimit | null {
  if (usageLimitPhrase.test(text)) {
    const start = resetStart.exec(text);
    const when = start === null ? undefined : resetPhrase.exec(text.slice(start.index + start[0].length))?.groups?.when?.trim();
    return { kind: 'usage', text, reset: when === undefined || when.length === 0 ? null : when };
  }
  if (rateLimitPhrase.test(text)) return { kind: 'rate', text, reset: null };
  return null;
}

/** The reason the engine records for a limit Codex reported, in the form of the one for Claude Code. */
export function codexLimitReason(limit: CodexLimit): string {
  const which = limit.kind === 'usage' ? 'a usage limit' : 'a rate limit';
  return `Codex reported ${which} of the provider${limit.reset === null ? '' : `, which resets ${limit.reset}`}: ${limit.text}`;
}
