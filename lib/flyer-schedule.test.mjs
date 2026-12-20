import { test } from "node:test";
import assert from "node:assert/strict";
import { needsUpdateCheck, parseFlyerEndDate } from "./flyer-schedule.ts";

const flyer = { success: true, dateRange: "Dec 16 – Dec 22" };

function at(year, month, day, hour = 12) {
  return new Date(year, month - 1, day, hour, 0, 0).getTime();
}

test("no update checks through the final day", () => {
  assert.equal(needsUpdateCheck(flyer, at(2026, 12, 16)), false);
  assert.equal(needsUpdateCheck(flyer, at(2026, 12, 21, 0)), false);
  assert.equal(needsUpdateCheck(flyer, at(2026, 12, 22, 23)), false);
});

test("checks start at 1am the day after the final day and keep going", () => {
  assert.equal(needsUpdateCheck(flyer, at(2026, 12, 23, 0)), false);
  assert.equal(needsUpdateCheck(flyer, at(2026, 12, 23, 1)), true);
  assert.equal(needsUpdateCheck(flyer, at(2026, 12, 26, 12)), true);
});

test("a refreshed flyer's next date range suppresses checks again", () => {
  const next = { success: true, dateRange: "Dec 23 – Dec 29" };
  assert.equal(needsUpdateCheck(next, at(2026, 12, 23, 1)), false);
  assert.equal(needsUpdateCheck(next, at(2026, 12, 30, 1)), true);
});

test("legacy year suffixes and cross-year ranges parse", () => {
  assert.equal(
    parseFlyerEndDate("Dec 16 – Dec 22, 2026", new Date(2026, 11, 20)),
    new Date(2026, 11, 22, 0, 0, 0, 0).getTime()
  );
  assert.equal(
    parseFlyerEndDate("Dec 30 – Jan 5", new Date(2026, 11, 30)),
    new Date(2027, 0, 5, 0, 0, 0, 0).getTime()
  );
  assert.equal(parseFlyerEndDate("Current Week", new Date()), null);
});
