import { test as baseTest } from "@playwright/test";
import { appendFileSync } from "node:fs";
import { normalizePathname, patternToRegex } from "./normalize.js";
import { readExcludeFile, isExcluded, type ExcludeRule } from "./excludes.js";

/**
 * Re-export the public surface of `@playwright/test` so that tests whose
 * imports have been rewritten from `@playwright/test` to this package keep
 * resolving the same identifiers (chromium / firefox / webkit / selectors /
 * expect / devices / etc.). The local `test` defined below shadows the one
 * from `@playwright/test`.
 */
export * from "@playwright/test";

export { normalizePathname, patternToRegex } from "./normalize.js";

/**
 * Path prefix that identifies API requests we care about.
 * Defaults to "/api/". Override via CRITICAL_API_PATH_PREFIX.
 */
const API_PATH_PREFIX = process.env.CRITICAL_API_PATH_PREFIX || "/api/";

/**
 * Noisy endpoints excluded by default. Override via CRITICAL_API_EXCLUDES,
 * a comma-separated list of regex patterns.
 */
const DEFAULT_EXCLUDES: RegExp[] = [
  /www\.googletagmanager\.com/,
  /sentry\.io/,
  /hot-update/,
  /sockjs-node/,
];

function parseExcludes(): RegExp[] {
  const raw = process.env.CRITICAL_API_EXCLUDES;
  if (!raw) return DEFAULT_EXCLUDES;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => new RegExp(s));
}

const EXCLUDES = parseExcludes();

/**
 * Rules from CRITICAL_API_EXCLUDE_FILE (one per line, optionally method-scoped).
 * These are applied after normalization and silently drop matching
 * requests from both collection and blocking, so the report stays
 * focused on the APIs the user cares about.
 */
const EXCLUDE_FILE_RULES: ExcludeRule[] = (() => {
  const p = process.env.CRITICAL_API_EXCLUDE_FILE;
  if (!p) return [];
  try {
    return readExcludeFile(p);
  } catch (e) {
    process.stderr.write(
      `[critical-api-finder] failed to read CRITICAL_API_EXCLUDE_FILE ${p}: ${(e as Error).message}\n`,
    );
    return [];
  }
})();

const VALID_METHODS = new Set(["GET", "POST", "PUT", "DELETE", "PATCH"]);

function isTargetApi(method: string, url: string): boolean {
  if (!VALID_METHODS.has(method)) return false;
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return false;
  }
  if (!pathname.startsWith(API_PATH_PREFIX)) return false;
  for (const re of EXCLUDES) {
    if (re.test(url)) return false;
  }
  return true;
}

/**
 * Route glob scoped to the configured API prefix so that non-API traffic
 * (HTML / CSS / JS / assets) is not intercepted and HTTP cache stays usable.
 */
const ROUTE_GLOB = `**${API_PATH_PREFIX}**`;

/**
 * `test` extended from `@playwright/test` so the `page` fixture comes with a
 * route handler that:
 *   - Collects every target API call into `CRITICAL_API_COLLECT_FILE` as a
 *     normalized pattern (one line per request: `METHOD /pattern`). Dynamic
 *     segments (numeric ids, UUIDs, dates, hex hashes) are folded into
 *     placeholders so that re-running the test produces stable keys.
 *   - Short-circuits requests whose normalized pathname matches
 *     `CRITICAL_API_BLOCKED_PATTERN` with a 500 response, simulating a
 *     downstream failure. Matching is done by regex so any concrete id is
 *     caught.
 *
 * The env channel is how the CLI communicates with each Playwright test run.
 */
export const test = baseTest.extend({
  page: async ({ page, context }, use) => {
    const blockedPattern = process.env.CRITICAL_API_BLOCKED_PATTERN || null;
    const collectFile = process.env.CRITICAL_API_COLLECT_FILE || null;

    const blockedRegex = blockedPattern ? patternToRegex(blockedPattern) : null;

    // Route at the context level so that popups, new tabs, and pages opened
    // via `context.newPage()` are all covered. Page-level routing misses
    // those, which is the typical cause of "some APIs don't appear" reports.
    await context.route(ROUTE_GLOB, async (route) => {
      try {
        const method = route.request().method();
        const url = route.request().url();
        if (!isTargetApi(method, url)) {
          await route.continue();
          return;
        }
        const pathname = new URL(url).pathname;
        const normalized = normalizePathname(pathname);

        if (
          EXCLUDE_FILE_RULES.length > 0 &&
          isExcluded(EXCLUDE_FILE_RULES, method, pathname)
        ) {
          await route.continue();
          return;
        }

        if (collectFile) {
          try {
            appendFileSync(collectFile, `${method} ${normalized}\n`);
          } catch (e) {
            process.stderr.write(
              `[critical-api-finder] failed to append to collect file ${collectFile}: ${(e as Error).message}\n`,
            );
          }
        }

        if (blockedRegex && blockedRegex.test(pathname)) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "Blocked by critical-api-finder" }),
          });
          return;
        }

        await route.continue();
      } catch {
        try {
          await route.continue();
        } catch {
          // Route may already have been handled by a concurrent call; ignore.
        }
      }
    });

    await use(page);
  },
});
