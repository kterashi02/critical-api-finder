import fs from "node:fs";
import path from "node:path";

/**
 * Rewrite any import / require that references `@playwright/test` so it
 * resolves to this package instead. The source file itself is never mutated;
 * the CLI writes the rewritten content to a sibling file.
 */
export function rewriteImports(source: string): string {
  return source
    .replace(/(from\s+['"])@playwright\/test(['"])/g, `$1critical-api-finder$2`)
    .replace(/(require\s*\(\s*['"])@playwright\/test(['"]\s*\))/g, `$1critical-api-finder$2`);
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
