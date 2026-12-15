// The measure of the unfolded characters of a review body (TD12 of the
// review body that gives the status first): what a reader sees before
// opening a fold. The tests and the measures of the recorded runs use it,
// so M1, M3 and M6 are measured in one way. It is not part of the product.

/** The body with each `details` element removed, its summary and each fold inside it too. */
export function unfolded(body: string): string {
  let depth = 0;
  let kept = '';
  let at = 0;
  for (const match of body.matchAll(/<details>|<\/details>/g)) {
    if (depth === 0) kept += body.slice(at, match.index);
    depth += match[0] === '<details>' ? 1 : -1;
    if (depth < 0) throw new Error(`a closing </details> with no fold open, at ${String(match.index)}`);
    at = match.index + match[0].length;
  }
  if (depth !== 0) throw new Error('a fold that is not closed');
  return kept + body.slice(at);
}

/** The offset of the first `text` in the unfolded body: its offset in the body, less each character of a fold before it; -1 when no unfolded text holds it. */
export const unfoldedOffset = (body: string, text: string): number => unfolded(body).indexOf(text);
