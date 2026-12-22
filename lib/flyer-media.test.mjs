import { test } from "node:test";
import assert from "node:assert/strict";

import {
  hasLegacyMediaUris,
  materializeFlyerMedia,
  dataUriToBlob,
} from "./flyer-media.ts";

const PDF_DATA_URI = `data:application/pdf;base64,${Buffer.from("%PDF-1.4 test").toString("base64")}`;

test("dataUriToBlob decodes binary data URIs", async () => {
  const blob = await dataUriToBlob(PDF_DATA_URI);
  assert.ok(blob);
  assert.equal(blob.type, "application/pdf");
  assert.equal(await blob.text(), "%PDF-1.4 test");
});

test("materializeFlyerMedia swaps data URIs for blobs and removes strings", async () => {
  const raw = {
    success: true,
    pdfData: PDF_DATA_URI,
    flyerData: `data:image/png;base64,${Buffer.from("pngbytes").toString("base64")}`,
  };
  assert.equal(hasLegacyMediaUris(raw), true);
  const result = await materializeFlyerMedia(raw);
  assert.equal(hasLegacyMediaUris(result), false);
  assert.equal(result.pdfData, undefined);
  assert.equal(result.flyerData, undefined);
  assert.ok(result.pdfBlob instanceof Blob);
  assert.equal(await result.pdfBlob.text(), "%PDF-1.4 test");
  assert.equal(result.flyerBlob?.type, "image/png");
  assert.equal(await result.flyerBlob?.text(), "pngbytes");
});

test("materializeFlyerMedia leaves plain URLs and existing blobs untouched", async () => {
  const blob = new Blob(["already binary"], { type: "image/jpeg" });
  const raw = {
    pdfUrl: "https://example.com/flyer.pdf",
    flyerBlob: blob,
  };
  assert.equal(hasLegacyMediaUris(raw), false);
  const result = await materializeFlyerMedia(raw);
  assert.equal(result.pdfUrl, "https://example.com/flyer.pdf");
  assert.equal(result.flyerBlob, blob);
});
