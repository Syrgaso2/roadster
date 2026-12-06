import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PREVIEW_CLIENT_ID, previewClientSecret } from "./preview.ts";

test("preview client id is the public broker id", () => {
  assert.equal(PREVIEW_CLIENT_ID, "grok_preview");
});

test("preview client secret comes only from the environment", () => {
  const previous = process.env.GROK_PREVIEW_CLIENT_SECRET;
  try {
    delete process.env.GROK_PREVIEW_CLIENT_SECRET;
    assert.equal(previewClientSecret(), undefined);
    process.env.GROK_PREVIEW_CLIENT_SECRET = "   ";
    assert.equal(previewClientSecret(), undefined);
    process.env.GROK_PREVIEW_CLIENT_SECRET = "from-env";
    assert.equal(previewClientSecret(), "from-env");
  } finally {
    if (previous === undefined) delete process.env.GROK_PREVIEW_CLIENT_SECRET;
    else process.env.GROK_PREVIEW_CLIENT_SECRET = previous;
  }
});

test("preview module source does not embed a hex credential", () => {
  const source = readFileSync(new URL("./preview.ts", import.meta.url), "utf8");
  assert.equal(/\b[a-fA-F0-9]{32,}\b/.test(source), false);
});
