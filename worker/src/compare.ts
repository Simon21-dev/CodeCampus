/**
 * Output checker: exact match after normalising line endings, trailing spaces on each
 * line and trailing blank lines. This is the standard tolerance on most judges.
 */
export function normalize(s: string): string {
  const lines = s.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t]+$/, ""));
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

export const outputsMatch = (actual: string, expected: string) => normalize(actual) === normalize(expected);
