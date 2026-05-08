import { test } from "node:test";
import assert from "node:assert/strict";
import { rewriteImports } from "./transform.js";

test("rewriteImports: simple named import is rewritten", () => {
  const before = `import { test, expect } from "@playwright/test";`;
  const after = `import { test, expect } from "critical-api-finder";`;
  assert.equal(rewriteImports(before), after);
});

test("rewriteImports: single-quoted import is rewritten", () => {
  const before = `import { test } from '@playwright/test';`;
  const after = `import { test } from 'critical-api-finder';`;
  assert.equal(rewriteImports(before), after);
});

test("rewriteImports: type-only import is rewritten", () => {
  const before = `import type { Page } from "@playwright/test";`;
  const after = `import type { Page } from "critical-api-finder";`;
  assert.equal(rewriteImports(before), after);
});

test("rewriteImports: multi-line import is rewritten", () => {
  const before = `import {\n  test,\n  expect,\n  chromium,\n} from "@playwright/test";`;
  const after = `import {\n  test,\n  expect,\n  chromium,\n} from "critical-api-finder";`;
  assert.equal(rewriteImports(before), after);
});

test("rewriteImports: namespace import is rewritten", () => {
  const before = `import * as pw from "@playwright/test";`;
  const after = `import * as pw from "critical-api-finder";`;
  assert.equal(rewriteImports(before), after);
});

test("rewriteImports: indented import (inside a block) is rewritten", () => {
  const before = `  import { test } from "@playwright/test";`;
  const after = `  import { test } from "critical-api-finder";`;
  assert.equal(rewriteImports(before), after);
});

test("rewriteImports: require form is rewritten", () => {
  const before = `const { test } = require("@playwright/test");`;
  const after = `const { test } = require("critical-api-finder");`;
  assert.equal(rewriteImports(before), after);
});

test("rewriteImports: line-comment containing the spec name is preserved", () => {
  const input = `// see: import x from "@playwright/test"\nimport { test } from "@playwright/test";`;
  const expected = `// see: import x from "@playwright/test"\nimport { test } from "critical-api-finder";`;
  assert.equal(rewriteImports(input), expected);
});

test("rewriteImports: string literal containing the spec name is preserved", () => {
  const input = `const note = "import x from '@playwright/test'";`;
  assert.equal(rewriteImports(input), input);
});

test("rewriteImports: console.log of an import-looking string is preserved", () => {
  const input = `console.log("import x from \\"@playwright/test\\"");`;
  assert.equal(rewriteImports(input), input);
});

test("rewriteImports: block-comment containing the spec name is preserved", () => {
  const input = `/* example: import x from "@playwright/test" */\nfoo();`;
  assert.equal(rewriteImports(input), input);
});

test("rewriteImports: full file mixing imports and prose", () => {
  const before = [
    `import { test, expect } from "@playwright/test";`,
    `// previously: from "@playwright/test"`,
    `const docs = "from \\"@playwright/test\\" was the old import";`,
    `test("checkout", async ({ page }) => {`,
    `  await page.goto("/");`,
    `});`,
  ].join("\n");
  const after = [
    `import { test, expect } from "critical-api-finder";`,
    `// previously: from "@playwright/test"`,
    `const docs = "from \\"@playwright/test\\" was the old import";`,
    `test("checkout", async ({ page }) => {`,
    `  await page.goto("/");`,
    `});`,
  ].join("\n");
  assert.equal(rewriteImports(before), after);
});
