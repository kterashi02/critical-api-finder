# critical-api-finder

Find the APIs that are critical to a Playwright-tested user journey by blocking
each one in turn and observing whether the test still passes.

## Why

Identifying which backend endpoints a user journey actually depends on
is surprisingly hard. Reading the source of an SPA does not reliably
separate load-bearing requests from incidental ones (analytics,
feature-flag checks, warm caches, etc.).

`critical-api-finder` finds the dependency set empirically. It takes an
existing Playwright E2E test as the ground truth for "this journey
succeeded" and uses **fault injection** to find the critical API set:

1. Run the test once as a baseline and collect every API request it makes.
2. For each unique request pattern, re-run the test while short-circuiting
   that endpoint with a 500. If the test now fails, the endpoint is
   critical. If it still passes, it is not.

The output is an objective, reproducible list of endpoints whose
availability actually matters to the journey — useful as input for
SLO target-setting.

## Install

```bash
npm install -D @playwright/test critical-api-finder
```

`@playwright/test` is a peer dependency. The tool re-exports its public
surface and ships a `test` fixture that layers request interception on top
of the standard one, so existing specs need no source changes — the CLI
rewrites their import to `critical-api-finder` for one run and cleans up
afterwards.

## Quick start

Given a Playwright spec such as `tests/checkout.spec.ts`:

```bash
npx critical-api-find tests/checkout.spec.ts
```

The CLI will:

- Run a baseline pass and collect every API request (normalized so `/orders/42`
  and `/orders/43` collapse into the same `/orders/:id` pattern).
- Run the test once per unique pattern with that pattern blocked.
- Write a JSON report to `critical-api-results/verify-<journey-id>.json`.

The journey id is derived from the spec filename (`checkout.spec.ts` →
`checkout`).

## CLI options

```
critical-api-find <test-file> [options] [-- <playwright-args>]

  --baseline-only     Collect the API list only; skip the blocking loop.
                      Useful to inspect the raw request set first.
  --keep-generated    Keep the rewritten *.critical.spec.ts file after
                      the run (for debugging the import transform).
  --output-dir DIR    Directory for result files. Default: critical-api-results
  --headed            Run Playwright with a visible browser window.
  --debug             Launch the Playwright Inspector.
  --test-timeout MS   Per-test timeout override. When an API is blocked,
                      the failing action often hits Playwright's default
                      30s timeout; lowering this speeds the sweep up.
  --exclude-file FILE Path to a file listing endpoints to ignore.
  -h, --help          Show the help text.
```

Anything after `--` is forwarded verbatim to `playwright test`, e.g.
`critical-api-find tests/checkout.spec.ts -- --slow-mo=300`.

## Environment variables

| Variable | Purpose |
|---|---|
| `CRITICAL_API_PATH_PREFIX` | Path prefix that identifies API requests. Default: `/api/`. Set to your server's prefix (`/graphql/`, `/v1/`, …). |
| `CRITICAL_API_EXCLUDES` | Comma-separated list of regex patterns (matched against the full request URL) to drop from collection and blocking. Use this for noisy first-party endpoints. |
| `CRITICAL_API_EXCLUDE_FILE` | Path to a file listing endpoints to exclude, one per line. Each line is `[METHOD] <path-pattern>` where `<path-pattern>` may use the same placeholders as the normalizer (`:id`, `:uuid`, `:date`, `:hash`). Lines starting with `#` and blank lines are ignored. Equivalent to `--exclude-file`. |
| `CRITICAL_API_NORMALIZE_DISABLE` | Set to `1` or `true` to skip pathname normalization and use exact-path matching. |

By default the tool excludes a few common sources of noise:
`www.googletagmanager.com`, `sentry.io`, webpack hot-update chunks, and
SockJS traffic. Override the full list with `CRITICAL_API_EXCLUDES` if the
defaults interfere with your stack.

### Exclude file example

```
# Init-time calls that every page makes — not critical to any single journey.
GET /api/v2/app_config
GET /api/v2/user/me

# Frequently called but never load-bearing for this journey:
GET /api/v2/user/:id/bookmark
```

## Output

Two file shapes land in the output directory (`critical-api-results/` by
default):

### `verify-<journey-id>.json`

Produced by the full run. Each entry records whether blocking that pattern
broke the test.

```json
{
  "journeyId": "checkout",
  "testPath": "tests/checkout.spec.ts",
  "entries": [
    { "method": "GET",  "pattern": "/api/v2/user/me",     "critical": false },
    { "method": "POST", "pattern": "/api/orders",         "critical": true  },
    { "method": "GET",  "pattern": "/api/orders/:id",     "critical": true  }
  ]
}
```

### `apis-<journey-id>.json`

Produced by `--baseline-only`. A deduped list of every API pattern the
test hit during the baseline, without criticality information.

```json
[
  { "method": "GET",  "pattern": "/api/v2/user/me" },
  { "method": "POST", "pattern": "/api/orders" }
]
```

## Path normalization

API pathnames often contain dynamic segments (numeric ids, UUIDs, ISO dates,
hex hashes). A non-idempotent test creates different concrete ids every run,
so exact-path matching would miss. Before blocking, `critical-api-finder`
normalizes pathnames into placeholder patterns:

| Segment | Placeholder |
|---|---|
| Numeric id (`/42`) | `:id` |
| UUID (`/550e8400-…`) | `:uuid` |
| ISO date (`/2026-04-22`) | `:date` |
| Long hex hash (20+ chars) | `:hash` |

Disable with `CRITICAL_API_NORMALIZE_DISABLE=1` if you need exact-path
matching (e.g. when the path itself is part of the contract).

## Recommended `.gitignore`

The rewritten specs and the result directory are regenerated on every run,
so keep them out of version control:

```
*.critical.spec.ts
*.critical.spec.js
*.critical.test.ts
*.critical.test.js
critical-api-results/
```

## License

MIT
