import { test } from "node:test";
import { strictEqual, ok } from "node:assert/strict";
import { normalizePathname, patternToRegex } from "./normalize.js";

test("normalizePathname: numeric segment", () => {
  strictEqual(normalizePathname("/api/orders/42"), "/api/orders/:id");
  strictEqual(
    normalizePathname("/api/orders/42/detail"),
    "/api/orders/:id/detail",
  );
  strictEqual(
    normalizePathname("/api/orders/42/subitems/99"),
    "/api/orders/:id/subitems/:id",
  );
});

test("normalizePathname: UUID", () => {
  strictEqual(
    normalizePathname("/api/sessions/550e8400-e29b-41d4-a716-446655440000"),
    "/api/sessions/:uuid",
  );
  strictEqual(
    normalizePathname(
      "/api/sessions/550e8400-e29b-41d4-a716-446655440000/actions",
    ),
    "/api/sessions/:uuid/actions",
  );
});

test("normalizePathname: ISO date", () => {
  strictEqual(
    normalizePathname("/api/events/2026-04-22"),
    "/api/events/:date",
  );
  strictEqual(
    normalizePathname("/api/events/2026-04-22/summary"),
    "/api/events/:date/summary",
  );
});

test("normalizePathname: long hex hash", () => {
  strictEqual(
    normalizePathname("/api/resources/abcdef0123456789deadbeef"),
    "/api/resources/:hash",
  );
});

test("normalizePathname: date is preferred over numeric", () => {
  strictEqual(
    normalizePathname("/api/events/2026-04-22/summary"),
    "/api/events/:date/summary",
  );
});

test("normalizePathname: UUID is preferred over shorter patterns", () => {
  strictEqual(
    normalizePathname(
      "/api/uuids/550e8400-e29b-41d4-a716-446655440000/metadata",
    ),
    "/api/uuids/:uuid/metadata",
  );
});

test("normalizePathname: literal segments pass through", () => {
  strictEqual(normalizePathname("/api/orders"), "/api/orders");
  strictEqual(
    normalizePathname("/api/orders/active"),
    "/api/orders/active",
  );
});

test("normalizePathname: mixed segments", () => {
  strictEqual(
    normalizePathname(
      "/api/projects/42/events/2026-04-22/items/550e8400-e29b-41d4-a716-446655440000",
    ),
    "/api/projects/:id/events/:date/items/:uuid",
  );
});

test("normalizePathname: honors CRITICAL_API_NORMALIZE_DISABLE", () => {
  const prev = process.env.CRITICAL_API_NORMALIZE_DISABLE;
  try {
    process.env.CRITICAL_API_NORMALIZE_DISABLE = "1";
    strictEqual(
      normalizePathname("/api/orders/42"),
      "/api/orders/42",
    );
  } finally {
    if (prev === undefined) delete process.env.CRITICAL_API_NORMALIZE_DISABLE;
    else process.env.CRITICAL_API_NORMALIZE_DISABLE = prev;
  }
});

test("patternToRegex: numeric id pattern matches concrete paths", () => {
  const re = patternToRegex("/api/orders/:id/detail");
  ok(re.test("/api/orders/42/detail"));
  ok(re.test("/api/orders/1/detail"));
  ok(!re.test("/api/orders/abc/detail"));
  ok(!re.test("/api/orders/42"));
  ok(!re.test("/api/orders/42/detail/extra"));
});

test("patternToRegex: UUID pattern matches uuid only", () => {
  const re = patternToRegex("/api/sessions/:uuid");
  ok(re.test("/api/sessions/550e8400-e29b-41d4-a716-446655440000"));
  ok(re.test("/api/sessions/7c9e6679-7425-40de-944b-e07fc1f90ae7"));
  ok(!re.test("/api/sessions/42"));
  ok(!re.test("/api/sessions/plain"));
});

test("patternToRegex: date pattern matches ISO dates only", () => {
  const re = patternToRegex("/api/events/:date/summary");
  ok(re.test("/api/events/2026-04-22/summary"));
  ok(!re.test("/api/events/42/summary"));
  ok(!re.test("/api/events/abc/summary"));
});

test("patternToRegex: hash pattern requires 20+ hex chars", () => {
  const re = patternToRegex("/api/resources/:hash");
  ok(re.test("/api/resources/abcdef0123456789deadbeef"));
  ok(!re.test("/api/resources/abc123"));
});

test("patternToRegex: literal-only pattern matches itself only", () => {
  const re = patternToRegex("/api/static");
  ok(re.test("/api/static"));
  ok(!re.test("/api/static/foo"));
  ok(!re.test("/api/staticx"));
});

test("patternToRegex: multiple placeholders in one pattern", () => {
  const re = patternToRegex("/api/projects/:id/events/:date");
  ok(re.test("/api/projects/42/events/2026-04-22"));
  ok(!re.test("/api/projects/42/events/2026")); // year-only not a full date
  ok(!re.test("/api/projects/abc/events/2026-04-22"));
});

test("patternToRegex: regex metacharacters in literal are escaped", () => {
  // Suppose some API has literal dots in the path (rare but possible).
  const re = patternToRegex("/api/foo.bar/:id");
  ok(re.test("/api/foo.bar/42"));
  // The dot must be literal, not match any char:
  ok(!re.test("/api/fooxbar/42"));
});

test("round trip: normalize then match produces hit on original", () => {
  const original = "/api/orders/42/subitems/99";
  const pattern = normalizePathname(original);
  const re = patternToRegex(pattern);
  ok(re.test(original));
  ok(re.test("/api/orders/7/subitems/3")); // different concrete values
  ok(!re.test("/api/orders/7")); // missing trailing segment
});
