import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDate, formatMonth, shiftMonth, ubDate, ubMonth, ubTime } from "../../../src/shared/utils/format.ts";

test("Ulaanbaatar helpers shift UTC by eight hours", () => {
  assert.equal(ubMonth("2026-11-30T16:00:00Z"), "2026-12");
  assert.equal(ubDate("2026-12-01T15:59:00Z"), "2026-12-01");
  assert.equal(ubTime("2026-12-01T15:59:00Z"), "23:59");
});

test("formatDate uses YYYY.MM.DD for Mongolian and never shifts the day", () => {
  assert.equal(formatDate("2026-09-01", "mn"), "2026.09.01");
  assert.equal(formatDate("2026-09-01", "en"), "Sep 1, 2026");
});

test("formatMonth spells out Mongolian months", () => {
  assert.equal(formatMonth("2026-09", "mn"), "2026 оны 9-р сар");
  assert.equal(formatMonth("2026-09", "en"), "September 2026");
});

test("shiftMonth crosses year boundaries", () => {
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-10", -5), "2026-05");
});
