// The Families page renders against the built data. A ReferenceError here
// left the live page blank from 15 to 22 Dec 2026 while every data test passed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadAll } from '../app/src/data.js';
import { renderFamilies } from '../app/src/view-families.js';

test('the Families page renders', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => ({
    ok: true,
    json: async () => JSON.parse(readFileSync(new URL(`../app/${url}`, import.meta.url), 'utf8')),
  }));
  const el = { innerHTML: '', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  renderFamilies(el, await loadAll(), {});
  assert.match(el.innerHTML, /Families across generations/);
  assert.match(el.innerHTML, /The Janneys/);
  assert.match(el.innerHTML, /Marriages with a date/);
  assert.match(el.innerHTML, /about 1882/);
  assert.doesNotMatch(el.innerHTML, /undefined|NaN/);
});
