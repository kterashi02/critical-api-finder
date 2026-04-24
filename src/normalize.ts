/**
 * Pathname normalization.
 *
 * API pathnames often contain dynamically assigned segments (auto-generated
 * numeric ids, UUIDs, dates, session hashes). Running the same test N+1 times
 * produces different concrete paths for the same logical endpoint, which would
 * cause exact-match blocking to silently miss on every iteration after the
 * first.
 *
 * This module turns a concrete pathname into a placeholder-based pattern and
 * back into a RegExp that can match any concrete instance of that pattern.
 *
 *   /api/orders/42/detail         -> /api/orders/:id/detail
 *   /api/sessions/<uuid>          -> /api/sessions/:uuid
 *   /api/events/2026-04-22        -> /api/events/:date
 */

type Rule = {
  /** Regex that matches one concrete segment. Uses /g and anchored by "/". */
  regex: RegExp;
  /** Placeholder token inserted in place of the segment (including leading "/"). */
  replacement: string;
};

/**
 * Built-in rules. Order matters: more specific patterns must come first so
 * that e.g. a UUID or ISO date is not eagerly matched by the generic numeric
 * rule.
 */
const DEFAULT_RULES: Rule[] = [
  {
    // UUID v1-v5 (8-4-4-4-12)
    regex:
      /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi,
    replacement: "/:uuid",
  },
  {
    // ISO date (YYYY-MM-DD)
    regex: /\/\d{4}-\d{2}-\d{2}(?=\/|$)/g,
    replacement: "/:date",
  },
  {
    // Long hex hash (20 or more characters)
    regex: /\/[0-9a-f]{20,}(?=\/|$)/gi,
    replacement: "/:hash",
  },
  {
    // Numeric segment — must come last so it does not eat date digits.
    regex: /\/\d+(?=\/|$)/g,
    replacement: "/:id",
  },
];

function normalizeDisabled(): boolean {
  return process.env.CRITICAL_API_NORMALIZE_DISABLE === "1" ||
    process.env.CRITICAL_API_NORMALIZE_DISABLE === "true";
}

/**
 * Normalize a pathname into its pattern form.
 *
 * Respects the `CRITICAL_API_NORMALIZE_DISABLE` env flag: when set, the
 * pathname is returned unchanged (useful when a project needs exact-path
 * matching).
 */
export function normalizePathname(pathname: string): string {
  if (normalizeDisabled()) return pathname;
  let result = pathname;
  for (const rule of DEFAULT_RULES) {
    result = result.replace(rule.regex, rule.replacement);
  }
  return result;
}

const PLACEHOLDER_EXPANSIONS: Array<[string, string]> = [
  [":uuid", "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"],
  [":date", "\\d{4}-\\d{2}-\\d{2}"],
  [":hash", "[0-9a-f]{20,}"],
  [":id", "\\d+"],
];

function escapeRegexLiteral(s: string): string {
  return s.replace(/[.+*?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Turn a pattern (produced by `normalizePathname`) into an anchored RegExp
 * that matches any concrete pathname that corresponds to the pattern.
 *
 *   /api/orders/:id/detail   ->   /^\/api\/orders\/\d+\/detail$/i
 *
 * The RegExp is case-insensitive so that UUID / hex segments written in
 * either case are matched.
 */
export function patternToRegex(pattern: string): RegExp {
  // Split on placeholder tokens so we can escape the literal parts without
  // touching the placeholders themselves.
  const tokens: string[] = [];
  let remaining = pattern;
  while (remaining.length > 0) {
    let matched = false;
    for (const [placeholder, expansion] of PLACEHOLDER_EXPANSIONS) {
      if (remaining.startsWith(placeholder)) {
        tokens.push(expansion);
        remaining = remaining.slice(placeholder.length);
        matched = true;
        break;
      }
    }
    if (matched) continue;
    // Consume one literal character.
    tokens.push(escapeRegexLiteral(remaining[0]));
    remaining = remaining.slice(1);
  }
  return new RegExp(`^${tokens.join("")}$`, "i");
}
