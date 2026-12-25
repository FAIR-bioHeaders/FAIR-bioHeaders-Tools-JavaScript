/**
 * The browser import graph audit (fair-bioheaders.github.io#114, Tools#249).
 *
 * `src/browser.js` is a browser entry only if its STATIC import graph contains
 * no Node-only specifier. This walks it the way a browser would resolve it:
 * relative imports into this package's source, and the one bare dependency
 * `@fair-bioheaders/core` into its installed ESM. A `node:` specifier at module
 * level anywhere in that closure fails the test. Dynamic `import()` is allowed
 * only where the entry never evaluates it: the Node default loader in
 * `src/engine.js`, reached only when no loader was installed - the browser
 * entry always installs one, first thing.
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const ENTRY = new URL('../src/browser.js', import.meta.url);
const SRC = new URL('../src/', import.meta.url);

const STATIC = /^\s*import(?:\s+[^'"]*?\sfrom\s*)?["']([^"']+)["']/gm;
const DYNAMIC = /import\(\s*["']([^"']+)["']\s*\)/g;

/**
 * The only dynamic Node specifiers permitted in the graph, per file, each on
 * a path the browser entry never evaluates:
 * - `engine.js`: only inside `defaultLoader`, replaced by `configureEngine`
 *   before any browser call;
 * - the core package's `index.js`: only inside `bundledModule()`, reached only
 *   by `FhCore.load()` with NO source (the entry always passes bytes).
 */
const DYNAMIC_ALLOW = {
  'engine.js': ['node:fs/promises', 'node:module'],
  'index.js': ['node:fs/promises'],
};

async function closure(url, seen = new Map()) {
  const key = url.href;
  if (seen.has(key)) return seen;
  const text = await readFile(url, 'utf8');
  seen.set(key, text);
  for (const [, spec] of text.matchAll(STATIC)) {
    if (spec.startsWith('./') || spec.startsWith('../')) {
      await closure(new URL(spec, url), seen);
    } else if (spec === '@fair-bioheaders/core') {
      await closure(new URL('../node_modules/@fair-bioheaders/core/index.js', import.meta.url), seen);
    } else {
      assert.ok(spec.startsWith('node:'), `unexpected bare specifier ${JSON.stringify(spec)} in the browser graph (${key})`);
      assert.fail(`${key} statically imports ${spec}`);
    }
  }
  return seen;
}

test('the browser entry graph is Node-free at module level', async () => {
  const files = await closure(ENTRY);
  const names = [...files.keys()].map((href) => href.split('/').pop());
  assert.ok(files.size >= 6, `unexpectedly small graph: ${names.join(', ')}`);
  for (const [href, text] of files) {
    for (const [, spec] of text.matchAll(STATIC)) {
      assert.ok(!spec.startsWith('node:'), `${href.split('/').pop()} statically imports ${spec}`);
    }
    const base = href.split('/').pop();
    const allowed = DYNAMIC_ALLOW[base] ?? [];
    for (const [, spec] of text.matchAll(DYNAMIC)) {
      if (spec.startsWith('node:')) {
        assert.ok(allowed.includes(spec), `${base} dynamically imports ${spec}, not on the allowlist`);
      }
    }
  }
  for (const must of ['browser.js', 'engine.js', 'metadata.js', 'report.js', 'errors.js']) {
    assert.ok(files.has(new URL(must, SRC).href), `${must} should be in the browser graph`);
  }
  assert.ok(names.includes('index.js'), 'the core engine module itself must be in the graph');
  // the Node-only surface stays out entirely
  for (const out of ['reader.js', 'index.js', 'js-reader.js', 'drafts.js', 'registry.js', 'checksum.js', 'yaml.js', 'validate.js', 'selection.js', 'features.js']) {
    const url = new URL(out, SRC).href;
    if (out === 'index.js') continue; // the core package's index.js is expected; this src/'s is not
    assert.ok(!files.has(url), `${out} must stay out of the browser graph`);
  }
  assert.ok(!files.has(new URL('index.js', SRC).href), 'this package\'s Node entry must stay out of the browser graph');
});
