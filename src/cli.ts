#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { generateSiblingSpec, removeIfExists } from "./transform.js";

interface CliOptions {
  testPath: string;
  baselineOnly: boolean;
  keepGenerated: boolean;
  outputDir: string;
  headed: boolean;
  debug: boolean;
  testTimeoutMs?: number;
  excludeFile?: string;
  passthroughArgs: string[];
}

function usage(): never {
  process.stderr.write(`Usage: critical-api-find <test-file> [options] [-- <playwright-args>]

Run a Playwright test unchanged and find the APIs whose failure breaks it.
Each request matching CRITICAL_API_PATH_PREFIX (default "/api/") is
collected during a baseline run as a normalized pattern, then each unique
pattern is blocked in turn while the test is re-run. Patterns whose
blocking causes the test to fail are reported as critical.

Dynamic segments (numeric ids, UUIDs, dates, long hex hashes) are folded
into placeholders (:id, :uuid, :date, :hash) so that repeated runs of a
non-idempotent test produce stable keys.

Options:
  --baseline-only     Run the baseline (API collection) only; skip the
                      blocking loop.
  --keep-generated    Keep the rewritten *.critical.spec.ts file after
                      the run (useful for debugging the transform).
  --output-dir DIR    Directory for result files (default: critical-api-results).
  --headed            Run Playwright with a visible browser window.
  --debug             Launch the Playwright Inspector (step through).
  --test-timeout MS   Override the per-test timeout in milliseconds.
                      Useful to cap iteration time when a blocked API
                      causes actions to wait for a full default timeout.
  --exclude-file FILE Path to a file listing excluded API patterns
                      (same as CRITICAL_API_EXCLUDE_FILE, takes precedence).
  -h, --help          Show this message.

Anything after "--" is forwarded verbatim to "playwright test". For
example, add "--slow-mo=200" to visually slow the headed run.

Environment (read by the bundled Playwright fixture):
  CRITICAL_API_PATH_PREFIX
                       Path prefix that identifies API requests.
                       Default: "/api/"
  CRITICAL_API_EXCLUDES
                       Comma-separated regex patterns (matched against
                       the full request URL) to exclude from collection
                       and blocking. Useful for noisy endpoints like
                       analytics.
  CRITICAL_API_EXCLUDE_FILE
                       Path to a file listing excluded API patterns, one
                       per line. Each line is "[METHOD] <path-pattern>"
                       where <path-pattern> can use the same placeholders
                       as the normalizer (:id, :uuid, :date, :hash).
                       Lines starting with "#" and blank lines are ignored.
  CRITICAL_API_NORMALIZE_DISABLE
                       Set to "1" or "true" to skip pathname normalization
                       and use exact-path matching.

Example:
  critical-api-find tests/checkout.spec.ts --headed --test-timeout=15000
  critical-api-find tests/checkout.spec.ts -- --slow-mo=300
`);
  process.exit(1);
}

function parseArgs(argv: string[]): CliOptions {
  const args = argv.slice(2);
  let testPath: string | undefined;
  let baselineOnly = false;
  let keepGenerated = false;
  let outputDir = "critical-api-results";
  let headed = false;
  let debug = false;
  let testTimeoutMs: number | undefined;
  let excludeFile: string | undefined;
  let passthroughArgs: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      passthroughArgs = args.slice(i + 1);
      break;
    }
    if (a === "-h" || a === "--help") usage();
    else if (a === "--baseline-only") baselineOnly = true;
    else if (a === "--keep-generated") keepGenerated = true;
    else if (a === "--headed") headed = true;
    else if (a === "--debug") debug = true;
    else if (a === "--output-dir") outputDir = args[++i] ?? outputDir;
    else if (a.startsWith("--output-dir=")) {
      outputDir = a.slice("--output-dir=".length);
    } else if (a === "--test-timeout") {
      testTimeoutMs = parseTimeout(args[++i]);
    } else if (a.startsWith("--test-timeout=")) {
      testTimeoutMs = parseTimeout(a.slice("--test-timeout=".length));
    } else if (a === "--exclude-file") {
      excludeFile = args[++i];
    } else if (a.startsWith("--exclude-file=")) {
      excludeFile = a.slice("--exclude-file=".length);
    } else if (!a.startsWith("-")) {
      if (testPath !== undefined) {
        process.stderr.write(
          `Multiple test files are not supported (got "${testPath}" and "${a}")\n`,
        );
        usage();
      }
      testPath = a;
    } else {
      process.stderr.write(`Unknown option: ${a}\n`);
      usage();
    }
  }

  if (!testPath) usage();
  return {
    testPath,
    baselineOnly,
    keepGenerated,
    outputDir,
    headed,
    debug,
    testTimeoutMs,
    excludeFile,
    passthroughArgs,
  };
}

function parseTimeout(raw: string | undefined): number {
  if (!raw) {
    process.stderr.write("Missing value for --test-timeout\n");
    usage();
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    process.stderr.write(`Invalid --test-timeout value: ${raw}\n`);
    usage();
  }
  return n;
}

function buildPlaywrightArgs(
  testPath: string,
  opts: CliOptions,
): string[] {
  const args = [
    "playwright",
    "test",
    testPath,
    "--reporter=dot",
    "--workers=1",
    // Fail fast so each iteration exits as soon as the blocked API breaks
    // the test, rather than retrying under the project's normal config.
    "--max-failures=1",
    "--retries=0",
  ];
  if (opts.headed) args.push("--headed");
  if (opts.debug) args.push("--debug");
  if (opts.testTimeoutMs !== undefined) {
    args.push(`--timeout=${opts.testTimeoutMs}`);
  }
  args.push(...opts.passthroughArgs);
  return args;
}

function buildChildEnv(
  opts: CliOptions,
  overrides: Record<string, string>,
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env, ...overrides };
  if (opts.excludeFile) {
    // Resolve to absolute so the child does not have to share CWD.
    env.CRITICAL_API_EXCLUDE_FILE = path.resolve(opts.excludeFile);
  }
  return env;
}

function spawnPlaywright(
  testPath: string,
  opts: CliOptions,
  env: Record<string, string>,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn("npx", buildPlaywrightArgs(testPath, opts), {
      stdio: "inherit",
      env: buildChildEnv(opts, env),
    });
    child.on("error", reject);
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

function deriveJourneyId(testPath: string): string {
  return path.basename(testPath).replace(/\.(spec|test)\.[tj]sx?$/, "");
}

interface ApiEntry {
  method: string;
  pattern: string;
}

interface VerifyEntry extends ApiEntry {
  critical: boolean;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv);

  if (!fs.existsSync(opts.testPath)) {
    process.stderr.write(`Test file not found: ${opts.testPath}\n`);
    process.exit(1);
  }

  if (opts.excludeFile && !fs.existsSync(opts.excludeFile)) {
    process.stderr.write(`Exclude file not found: ${opts.excludeFile}\n`);
    process.exit(1);
  }
  if (opts.excludeFile) {
    process.stdout.write(`Using exclude file: ${path.resolve(opts.excludeFile)}\n`);
  }

  const journeyId = deriveJourneyId(opts.testPath);
  const resolvedOutDir = path.resolve(opts.outputDir);
  fs.mkdirSync(resolvedOutDir, { recursive: true });

  const generatedPath = generateSiblingSpec(opts.testPath);
  process.stdout.write(`\nGenerated: ${generatedPath}\n`);

  // Intermediate file used to pipe observed APIs from the child Playwright
  // process back to the CLI. It is a plumbing detail — users do not need
  // to see it — so it lives in os.tmpdir() and is deleted after use.
  const collectFile = path.join(
    os.tmpdir(),
    `critical-api-finder-${journeyId}-${process.pid}.txt`,
  );

  const cleanup = () => {
    if (!opts.keepGenerated) removeIfExists(generatedPath);
    removeIfExists(collectFile);
  };

  // Ensure we still wipe the rewritten spec and tmp collect file when the
  // user Ctrl-Cs out of the block loop. Without this, the generated
  // *.critical.spec.ts gets left behind and the tmp file accumulates.
  const onSignal = (signal: NodeJS.Signals) => {
    cleanup();
    // 128 + signal number is the conventional shell exit code for signals.
    const code = signal === "SIGINT" ? 130 : 143;
    process.exit(code);
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  try {
    // --- Baseline + API collection ---
    fs.writeFileSync(collectFile, "");

    process.stdout.write(`\n=== Baseline: ${opts.testPath} ===\n`);
    const baselineCode = await spawnPlaywright(generatedPath, opts, {
      CRITICAL_API_COLLECT_FILE: collectFile,
    });

    if (baselineCode !== 0) {
      process.stderr.write(
        "\nBaseline failed. Fix the test before running the block loop.\n",
      );
      process.exit(baselineCode);
    }
    process.stdout.write("Baseline passed\n");

    // Dedup collected API patterns
    const raw = fs
      .readFileSync(collectFile, "utf-8")
      .split("\n")
      .filter(Boolean);
    const seen = new Set<string>();
    const apis: ApiEntry[] = [];
    for (const line of raw) {
      if (seen.has(line)) continue;
      seen.add(line);
      // Use indexOf rather than split(" ", 2): the latter discards anything
      // past the second token, so if a future change writes additional
      // whitespace-separated metadata to the collect file it would silently
      // be dropped. indexOf preserves the rest of the line in `pattern`.
      const sp = line.indexOf(" ");
      if (sp <= 0) continue;
      const method = line.slice(0, sp);
      const pattern = line.slice(sp + 1);
      if (!pattern) continue;
      apis.push({ method, pattern });
    }
    process.stdout.write(`Collected ${apis.length} unique API patterns\n`);

    if (opts.baselineOnly) {
      // When only baseline was requested, the collected list is the
      // primary artifact, so persist it. Otherwise it is redundant with
      // the pattern column in verify-{id}.json.
      const apisPath = path.join(resolvedOutDir, `apis-${journeyId}.json`);
      fs.writeFileSync(apisPath, JSON.stringify(apis, null, 2));
      process.stdout.write(
        `\n--baseline-only specified, exiting.\nAPI list: ${apisPath}\n`,
      );
      return;
    }

    // --- Block loop ---
    const entries: VerifyEntry[] = [];
    for (let i = 0; i < apis.length; i++) {
      const api = apis[i];
      process.stdout.write(
        `\n[${i + 1}/${apis.length}] Blocking ${api.method} ${api.pattern}\n`,
      );
      const code = await spawnPlaywright(generatedPath, opts, {
        CRITICAL_API_BLOCKED_PATTERN: api.pattern,
      });
      const critical = code !== 0;
      entries.push({ ...api, critical });
      process.stdout.write(critical ? "CRITICAL\n" : "ok\n");
    }

    const resultPath = path.join(resolvedOutDir, `verify-${journeyId}.json`);
    fs.writeFileSync(
      resultPath,
      JSON.stringify(
        { journeyId, testPath: opts.testPath, entries },
        null,
        2,
      ),
    );

    const criticalEntries = entries.filter((e) => e.critical);
    process.stdout.write(`\n=== Summary: ${journeyId} ===\n`);
    process.stdout.write(
      `Critical: ${criticalEntries.length} / ${entries.length}\n`,
    );
    for (const e of criticalEntries) {
      process.stdout.write(`  ${e.method} ${e.pattern}\n`);
    }
    process.stdout.write(`\nResults: ${resultPath}\n`);
  } finally {
    cleanup();
  }
}

main().catch((e) => {
  process.stderr.write(`${(e as Error).stack || e}\n`);
  process.exit(1);
});
