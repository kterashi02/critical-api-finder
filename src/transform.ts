import fs from "node:fs";
import path from "node:path";

/**
 * Rewrite any import / require that references `@playwright/test` so it
 * resolves to this package instead. The source file itself is never mutated;
 * the CLI writes the rewritten content to a sibling file.
 *
 * The rewrite is anchored to the start of a line so that occurrences inside
 * string literals or comments (e.g. `console.log("from '@playwright/test'")`,
 * `// import x from "@playwright/test"`) are not touched. Imports must
 * therefore start with the `import` keyword (or a continuation line whose
 * `from` is reached without crossing a `;`); the `require` form must start
 * with `const` / `let` / `var`. This covers the common Playwright spec
 * idioms while leaving prose alone. AST-based rewriting would be more
 * robust but is overkill for the patterns Playwright tests actually use.
 */
const IMPORT_RE = /^([\t ]*import\b[^;]*?\bfrom\s+['"])@playwright\/test(['"])/gm;
const REQUIRE_RE =
  /^([\t ]*(?:const|let|var)\b[^;]*?\brequire\s*\(\s*['"])@playwright\/test(['"]\s*\))/gm;

export function rewriteImports(source: string): string {
  return source
    .replace(IMPORT_RE, `$1critical-api-finder$2`)
    .replace(REQUIRE_RE, `$1critical-api-finder$2`);
}

/**
 * Write a rewritten copy of `originalPath` into the same directory with a
 * `.critical` infix before the test suffix.
 *
 * `tests/checkout.spec.ts` -> `tests/checkout.critical.spec.ts`
 *
 * Keeping the copy next to the original preserves relative imports the
 * original file may rely on (e.g. `./helpers`).
 */
export function generateSiblingSpec(originalPath: string): string {
  const absOriginal = path.resolve(originalPath);
  const content = fs.readFileSync(absOriginal, "utf-8");
  const transformed = rewriteImports(content);

  const dir = path.dirname(absOriginal);
  const base = path.basename(absOriginal);
  const generatedName = base.replace(
    /\.(spec|test)\.([tj]sx?)$/,
    ".critical.$1.$2",
  );
  if (generatedName === base) {
    throw new Error(
      `test file name must end with .spec.{ts,js,tsx,jsx} or .test.{ts,js,tsx,jsx}: ${originalPath}`,
    );
  }
  const generated = path.join(dir, generatedName);
  fs.writeFileSync(generated, transformed, "utf-8");
  return generated;
}

export function removeIfExists(p: string): void {
  if (fs.existsSync(p)) fs.unlinkSync(p);
}
