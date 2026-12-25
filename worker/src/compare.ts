/**
 * Output checker: exact match after normalising line endings, trailing spaces on each
 * line and trailing blank lines. This is the standard tolerance on most judges.
 */
export function normalize(s: string): string {
  const lines = s.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t]+$/, ""));
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** Word by word; numbers may differ by `tolerance`, absolute or relative, whichever allows more. */
export function decimalsMatch(actual: string, expected: string, tolerance: number): boolean {
  const words = (s: string) => s.trim().split(/\s+/);
  const [a, e] = [words(actual), words(expected)];
  return a.length === e.length && a.every((x, i) => {
    if (!NUMBER.test(x) || !NUMBER.test(e[i])) return x === e[i];
    const want = Number(e[i]);
    // The tiny extra absorbs binary rounding when the difference is exactly the tolerance.
    return Math.abs(Number(x) - want) <= tolerance * Math.max(1, Math.abs(want)) * (1 + 1e-9);
  });
}

/** Accepted answers are separated by a line containing only ---OR---. */
export const anyMatches = (actual: string, expected: string) =>
  expected.split(/^[ \t]*---OR---[ \t]*\r?$/m).some((e) => outputsMatch(actual, e.replace(/^\r?\n/, "")));

export const outputsMatch = (actual: string, expected: string) => normalize(actual) === normalize(expected);
