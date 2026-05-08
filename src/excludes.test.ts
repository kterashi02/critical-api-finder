import { test } from "node:test";
import { strictEqual, deepStrictEqual, ok } from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  parseExcludeLine,
  readExcludeFile,
  isExcluded,
} from "./excludes.js";

test("parseExcludeLine: plain pattern without method", () => {
  const rule = parseExcludeLine("/api/v2/app_config");
  ok(rule);
  strictEqual(rule.method, null);
  strictEqual(rule.pattern, "/api/v2/app_config");
  ok(rule.regex.test("/api/v2/app_config"));
  ok(!rule.regex.test("/api/v2/app_config/extra"));
});

test("parseExcludeLine: method + pattern", () => {
  const rule = parseExcludeLine("GET /api/v2/order/:id");
  ok(rule);
  strictEqual(rule.method, "GET");
  strictEqual(rule.pattern, "/api/v2/order/:id");
  ok(rule.regex.test("/api/v2/order/42"));
  ok(!rule.regex.test("/api/v2/order/42/detail"));
});

test("parseExcludeLine: method is upper-cased", () => {
  const rule = parseExcludeLine("get /api/foo");
  ok(rule);
  strictEqual(rule.method, "GET");
});

test("parseExcludeLine: comment line returns null", () => {
  strictEqual(parseExcludeLine("# just a comment"), null);
  strictEqual(parseExcludeLine("   # indented comment"), null);
});

test("parseExcludeLine: blank line returns null", () => {
  strictEqual(parseExcludeLine(""), null);
  strictEqual(parseExcludeLine("   "), null);
});

test("parseExcludeLine: bogus method returns null", () => {
  strictEqual(parseExcludeLine("FOO /api/bar"), null);
});

test("parseExcludeLine: three or more tokens returns null", () => {
  strictEqual(parseExcludeLine("GET /api/foo extra"), null);
});

test("parseExcludeLine: bare method without path returns null", () => {
  strictEqual(parseExcludeLine("GET"), null);
});

test("parseExcludeLine: single token without leading slash returns null", () => {
  strictEqual(parseExcludeLine("api/foo"), null);
  strictEqual(parseExcludeLine("foo"), null);
});

test("parseExcludeLine: method + non-path returns null", () => {
  strictEqual(parseExcludeLine("GET api/foo"), null);
});

test("readExcludeFile: missing file returns empty list", () => {
  const nonexistent = path.join(os.tmpdir(), `critical-api-excludes-missing-${Date.now()}.txt`);
  deepStrictEqual(readExcludeFile(nonexistent), []);
});

test("readExcludeFile: parses the example list and skips comments / blanks", () => {
  const p = path.join(os.tmpdir(), `critical-api-excludes-${Date.now()}.txt`);
  fs.writeFileSync(
    p,
    [
      "# init APIs",
      "GET /api/v2/app_config",
      "GET /api/v2/user/me",
      "",
      "# order",
      "GET /api/v2/order/:id",
      "GET /api/v2/order/:id/comment_draft",
      "/api/v2/resource_tree",
    ].join("\n"),
  );
  try {
    const rules = readExcludeFile(p);
    strictEqual(rules.length, 5);
    strictEqual(rules[0].pattern, "/api/v2/app_config");
    strictEqual(rules[2].method, "GET");
    strictEqual(rules[2].pattern, "/api/v2/order/:id");
    strictEqual(rules[4].method, null);
    strictEqual(rules[4].pattern, "/api/v2/resource_tree");
  } finally {
    fs.unlinkSync(p);
  }
});

test("isExcluded: method-specific rule only matches that method", () => {
  const rules = [parseExcludeLine("GET /api/v2/order/:id")!];
  ok(isExcluded(rules, "GET", "/api/v2/order/42"));
  ok(!isExcluded(rules, "POST", "/api/v2/order/42"));
});

test("isExcluded: method-less rule matches any method", () => {
  const rules = [parseExcludeLine("/api/v2/app_config")!];
  ok(isExcluded(rules, "GET", "/api/v2/app_config"));
  ok(isExcluded(rules, "POST", "/api/v2/app_config"));
});

test("isExcluded: no match when pathname differs", () => {
  const rules = [parseExcludeLine("GET /api/v2/order/:id")!];
  ok(!isExcluded(rules, "GET", "/api/v2/order/42/detail"));
  ok(!isExcluded(rules, "GET", "/api/v2/other"));
});

test("isExcluded: first matching rule wins, any of several can match", () => {
  const rules = [
    parseExcludeLine("GET /api/v2/user/:id/bookmark")!,
    parseExcludeLine("GET /api/v2/user/me")!,
  ];
  ok(isExcluded(rules, "GET", "/api/v2/user/2/bookmark"));
  ok(isExcluded(rules, "GET", "/api/v2/user/me"));
  ok(!isExcluded(rules, "GET", "/api/v2/user/me/profile"));
});

test("isExcluded: empty rules list returns false", () => {
  ok(!isExcluded([], "GET", "/api/foo"));
});
