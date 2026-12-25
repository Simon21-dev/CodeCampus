/**
 * Code similarity by winnowing (Schleimer, Wilkerson, Aiken 2003), the method behind MOSS.
 * Comments and layout are dropped and names, numbers and strings are blanked, so renaming
 * variables, re-indenting or editing messages does not hide a copy. What is left is cut into
 * overlapping k-token pieces and a stable sample of their hashes is compared.
 */
const K = 8;
const WINDOW = 4;

const KEYWORDS = new Set((
  "if else for while do switch case default break continue return goto void int long short char float double bool boolean unsigned signed const static " +
  "struct class public private protected new delete try catch finally throw throws import package using namespace include define template typename auto " +
  "def elif in not and or is lambda pass with as from yield global None True False true false null undefined function let var typeof instanceof of async await " +
  "interface extends implements enum type this self super print input range len map filter printf scanf cin cout endl vector string sort push pop"
).split(" "));

const TOKEN = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|[A-Za-z_$][\w$]*|\d[\w.]*|\S/g;

export function tokenize(code: string, language: string): string[] {
  const src = language === "python" ? code.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|#[^\n]*/g, (_m, str) => str ?? "") : code;
  const out: string[] = [];
  for (const [t] of src.matchAll(TOKEN)) {
    if (language !== "python" && (t.startsWith("//") || t.startsWith("/*"))) continue;
    if (/^["'`]/.test(t)) out.push("S");
    else if (/^\d/.test(t)) out.push("N");
    else if (/^[A-Za-z_$]/.test(t)) out.push(KEYWORDS.has(t) ? t : "V");
    else if (t !== ";" ) out.push(t);
  }
  return out;
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function fingerprint(code: string, language: string): Set<number> {
  const tokens = tokenize(code, language);
  const hashes: number[] = [];
  for (let i = 0; i + K <= tokens.length; i++) hashes.push(hash(tokens.slice(i, i + K).join(" ")));
  const picked = new Set<number>();
  if (hashes.length <= WINDOW) hashes.forEach((h) => picked.add(h));
  else for (let i = 0; i + WINDOW <= hashes.length; i++) picked.add(Math.min(...hashes.slice(i, i + WINDOW)));
  return picked;
}

/** Too little code to say anything: short correct answers all look alike. */
export const MIN_FINGERPRINTS = 12;

/** 0-100: the share of both programs that is common to them. */
export function similarity(a: Set<number>, b: Set<number>) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const h of a) if (b.has(h)) shared++;
  return Math.round((200 * shared) / (a.size + b.size));
}

/** Languages close enough to compare with each other. */
export const family = (language: string) => ({ cpp: "c", typescript: "javascript" })[language] ?? language;
