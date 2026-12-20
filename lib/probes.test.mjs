import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extractBestDateRange,
  extractMoCDateFromUrl,
  extractShopNKartDates,
  formatAlbertsonsDateRange,
  formatCoopDateRange,
} from "./probes.ts";

const NOW = new Date("2026-12-20T12:00:00Z");

test("Shop N Kart parses the abbreviated month markup", () => {
  const html = `
    <img alt="Dec. 16-24  2026">
    <span class="Normal_text xr_s36">December 2026</span>
  `;
  const { shopNKartDate, ionDate } = extractShopNKartDates(html, NOW);
  assert.equal(shopNKartDate, "Dec 16 – Dec 24, 2026");
  assert.equal(ionDate, "December 2026");
});

test("Shop N Kart still parses the older full-month markup", () => {
  const html = `<p>Weekly Ad December 3-9 2025</p>`;
  const { shopNKartDate } = extractShopNKartDates(
    html,
    new Date("2025-12-04T12:00:00Z")
  );
  assert.equal(shopNKartDate, "Dec 3 – Dec 9, 2025");
});

test("stale archive dates are ignored instead of winning", () => {
  const html = `
    <p>Old flyer December 6-12 2017</p>
    <p>Current flyer Dec. 16-24 2026</p>
  `;
  assert.equal(
    extractBestDateRange(html, NOW, 60),
    "Dec 16 – Dec 24, 2026"
  );
  assert.equal(extractBestDateRange("December 6-12 2017", NOW, 60), null);
});

test("generic parser handles cross-year and numeric ranges", () => {
  assert.equal(
    extractBestDateRange("December 30 - January 5, 2027", new Date("2027-01-02T12:00:00Z")),
    "Dec 30 – Jan 5, 2027"
  );
  assert.equal(
    extractBestDateRange("12/16/2026 - 12/24/2026", NOW),
    "Dec 16 – Dec 24, 2026"
  );
});

test("Co-op date range comes from the filename and survives a rename", () => {
  assert.equal(
    formatCoopDateRange(
      "https://ashlandfood.coop/sites/default/files/sales-flyers/2026-12/w3_web_december-16-to-22.pdf",
      NOW
    ),
    "Dec 16 – Dec 22, 2026"
  );
  assert.equal(
    formatCoopDateRange(
      "https://ashlandfood.coop/sites/default/files/sales-flyers/2026-12/week3_dec-16-22.pdf",
      NOW
    ),
    "Dec 16 – Dec 22, 2026"
  );
  assert.equal(
    formatCoopDateRange(
      "https://ashlandfood.coop/sites/default/files/sales-flyers/2026-12/mystery.pdf",
      NOW
    ),
    ""
  );
});

test("Market of Choice date does not depend on the -MoC suffix", () => {
  assert.equal(
    extractMoCDateFromUrl(
      "https://static.marketofchoice.com/uploads/2025/12/2025-12-05-MoC-Weekly-Specials.pdf"
    ),
    "2025-12-05"
  );
  assert.equal(
    extractMoCDateFromUrl(
      "https://static.marketofchoice.com/uploads/2025/12/2025-12-05-weekly.pdf"
    ),
    "2025-12-05"
  );
  assert.equal(
    extractMoCDateFromUrl(
      "https://static.marketofchoice.com/uploads/2025/12/5/weekly.pdf"
    ),
    "2025-12-05"
  );
  assert.equal(extractMoCDateFromUrl("https://example.com/flyer.pdf"), null);
});

test("Albertsons date formatting is unchanged", () => {
  assert.equal(
    formatAlbertsonsDateRange("2026-12-16T00:00:00Z", "2026-12-22T23:59:59Z"),
    "Dec 16 – Dec 22, 2026"
  );
});
