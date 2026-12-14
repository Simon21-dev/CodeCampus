import { get } from "./api";
import type { Language } from "./types";

let cache: Promise<Language[]> | null = null;
export const loadLanguages = () => (cache ??= get<Language[]>("/problems/languages").catch((e) => { cache = null; throw e; }));
