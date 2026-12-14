/**
 * Per-language judging settings. Interpreted/JIT languages get a time multiplier so the
 * same problem is fair in every language (common practice on college judges):
 *   effective limit = timeLimit * timeFactor + startupMs
 * memoryAllowanceMb is runtime overhead (JVM, V8, CPython) excluded from the MLE check.
 */
export interface LanguageSpec {
  id: string;
  sourceFile: (code: string) => string;
  timeFactor: number;
  startupMs: number;
  memoryAllowanceMb: number;
}

const JAVA_CLASS_RE = /public\s+(?:final\s+|abstract\s+)*class\s+([A-Za-z_][A-Za-z0-9_]*)/;

/** Java: the file must be named after the public class. Students often write `Solution`. */
export function javaMainClass(code: string): string {
  const m = code.match(JAVA_CLASS_RE);
  return m && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(m[1]) ? m[1] : "Main";
}

export const LANGUAGES: Record<string, LanguageSpec> = {
  c:          { id: "c",          sourceFile: () => "main.c",   timeFactor: 1,   startupMs: 0,   memoryAllowanceMb: 0 },
  cpp:        { id: "cpp",        sourceFile: () => "main.cpp", timeFactor: 1,   startupMs: 0,   memoryAllowanceMb: 0 },
  java:       { id: "java",       sourceFile: (c) => `${javaMainClass(c)}.java`, timeFactor: 2, startupMs: 500, memoryAllowanceMb: 64 },
  javascript: { id: "javascript", sourceFile: () => "main.js",  timeFactor: 2,   startupMs: 200, memoryAllowanceMb: 48 },
  typescript: { id: "typescript", sourceFile: () => "main.ts",  timeFactor: 2,   startupMs: 200, memoryAllowanceMb: 48 },
  python:     { id: "python",     sourceFile: () => "main.py",  timeFactor: 3,   startupMs: 100, memoryAllowanceMb: 16 },
};
