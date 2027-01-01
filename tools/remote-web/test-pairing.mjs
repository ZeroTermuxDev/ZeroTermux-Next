import assert from "node:assert/strict";
import { test } from "node:test";

import { markPaired, onInvalidate, store } from "./src/store.js";

test("pairing starts one event stream even if the focus check wins the race", () => {
  const streams = [];
  store.backend = { subscribeDomains: (handle) => streams.push(handle) };
  const seen = [];
  const off = onInvalidate("sessions", (domain) => seen.push(domain));
  try {
    assert.equal(markPaired(), true);
    const browser = { name: "This browser" };
    assert.equal(markPaired(browser), false);
    assert.equal(store.browser, browser);
    assert.equal(streams.length, 1);
    streams[0](["environments", "sessions"]);
    assert.deepEqual(seen, ["sessions"]);
  } finally {
    off();
    Object.assign(store, { backend: null, paired: false, browser: null });
  }
});
