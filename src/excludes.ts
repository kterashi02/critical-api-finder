import fs from "node:fs";
import path from "node:path";
import { patternToRegex } from "./normalize.js";

/**
 * A parsed exclude rule read from the exclude file. `method` of `null`
 * matches any HTTP method; a concrete method (upper-cased) matches only
 * that verb. `regex` is derived from the normalized-path pattern via
 * `patternToRegex`, so the rule should be compared against a pathname
 * that has also been normalized.
 */
export interface ExcludeRule {
  method: string | null;
  regex: RegExp;
  /** Original pattern string kept for debug output. */
  pattern: string;
}

/**
 * Parse a single line of the exclude file.
 *
 *   "GET /api/v2/order/:id"   -> { method: "GET", regex: /^\/api\/v2\/order\/\d+$/i, pattern: "/api/v2/order/:id" }
 *   "/api/v2/app_config"   -> { method: null, regex: /^\/api\/v2\/app_config$/i, pattern: "/api/v2/app_config" }
 *   "# comment" / ""          -> null
 */
export function parseExcludeLine(line: string): ExcludeRule | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) return null;

  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) {
    // Reject anything that does not look like a path. Without this guard a
    // line containing only a verb (e.g. "GET") would be parsed as a literal
    // pattern, which never matches but does so silently — leaving the user
    // wondering why their exclude has no effect.
    if (!parts[0].startsWith("/")) return null;
    return {
      method: null,
      regex: patternToRegex(parts[0]),
      pattern: parts[0],
    };
  }
  if (parts.length === 2) {
    const methodCandidate = parts[0].toUpperCase();
    const valid = ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"];
    if (!valid.includes(methodCandidate)) return null;
    if (!parts[1].startsWith("/")) return null;
    return {
      method: methodCandidate,
      regex: patternToRegex(parts[1]),
      pattern: parts[1],
    };
  }
  return null;
}

/**
 * Read and parse an exclude file. Unknown lines are silently ignored so
 * a file with section headers / ad-hoc notes only excludes what is
 * syntactically valid.
 *
 * If the file does not exist, returns an empty list. Callers can surface
 * a warning separately.
 */
export function readExcludeFile(filePath: string): ExcludeRule[] {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) return [];
  const content = fs.readFileSync(resolved, "utf-8");
  const rules: ExcludeRule[] = [];
  for (const line of content.split("\n")) {
    const rule = parseExcludeLine(line);
    if (rule) rules.push(rule);
  }
  return rules;
}

/**
 * Is a request matched by any of the rules?
 *
 * `pathname` is the raw request pathname (e.g. `/api/v2/order/42`). The
 * rule regex was produced by `patternToRegex` so placeholders such as
 * `:id` expand to `\d+`; the match therefore runs against concrete paths
 * directly — no need to normalize first.
 */
export function isExcluded(
  rules: ExcludeRule[],
  method: string,
  pathname: string,
): boolean {
  for (const rule of rules) {
    if (rule.method && rule.method !== method) continue;
    if (rule.regex.test(pathname)) return true;
  }
  return false;
}
