/**
 * The ajv configuration is a claim, so it is asserted as one.
 *
 * `docs/CAPABILITY.md` states the exact configuration and the two strict-mode
 * relaxations the released bytes require. Until this file existed that statement was
 * true of a literal inside a private function, and it mattered unevenly: three of the
 * four drift cases you can inject into it fail the suite loudly (a draft-07 entry
 * point, `validateFormats: false`, or removing either relaxation), but `strict: 'log'`
 * in place of `strict: true` plus the two relaxations changes nothing observable,
 * passes every vector, and quietly voids the guarantee.
 *
 * So the configuration is exported, frozen and asserted key by key here, and
 * `scripts/capability/ajv-dialect.mjs` builds its study instances from it through
 * `createCompiler()`: the study measures the configuration in use, not a copy of it
 * maintained by hand.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { AJV_CONFIG, AJV_ENTRY, AJV_FORMATS, createCompiler } from '../src/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const provenance = JSON.parse(readFileSync(join(ROOT, 'schemas', 'provenance.json'), 'utf8'));

/** Every contract copy this build bundles, as `[type, release]`, in registry order. */
const bundled = [];
for (const [release, row] of Object.entries(provenance.releases)) {
  for (const [type, entry] of Object.entries(row)) {
    if (entry !== null && typeof entry === 'object' && typeof entry.file === 'string') bundled.push([type, release]);
  }
}

/**
 * The vendored bytes of one contract, with `$id` removed the way the library does it.
 *
 * @param {string} type
 * @param {string} release
 * @param {boolean} [keepId]
 */
function contract(type, release, keepId = false) {
  const schema = structuredClone(JSON.parse(readFileSync(join(ROOT, 'schemas', provenance.releases[release][type].file), 'utf8')));
  if (!keepId) delete schema.$id;
  return schema;
}

describe('the declared ajv configuration', () => {
  it('is exactly the documented six keys, and nothing else', () => {
    assert.deepEqual(
      { ...AJV_CONFIG },
      {
        strict: true,
        strictRequired: false,
        strictTypes: false,
        validateFormats: true,
        allowUnionTypes: true,
        allErrors: false,
      },
      'AJV_CONFIG changed; docs/CAPABILITY.md and the reasoning recorded on the export speak to each key',
    );
    // The case the suite cannot otherwise see: 'log' behaves identically on these
    // bytes, so only an identity assertion keeps it from silently replacing `true`.
    assert.equal(AJV_CONFIG.strict, true, "strict must be the boolean true, not 'log' or false");
  });

  it('cannot be mutated through the export', () => {
    assert.ok(Object.isFrozen(AJV_CONFIG), 'AJV_CONFIG must be frozen: a mutable singleton is not a guarantee');
    assert.ok(Object.isFrozen(AJV_FORMATS));
    assert.throws(() => {
      AJV_CONFIG.validateFormats = false;
    }, TypeError);
    assert.equal(AJV_CONFIG.validateFormats, true, 'and the attempt must not have changed it');
  });

  it('names the 2020-12 entry point, which the released bytes insist on', () => {
    assert.equal(AJV_ENTRY, 'ajv/dist/2020');
    assert.equal(AJV_FORMATS.length, 2);
    assert.deepEqual([...AJV_FORMATS], ['date', 'uri']);
    // And the alternative is not a preference: the plain `ajv` entry point is a
    // draft-07 build, and the released bytes refuse it by declaring their dialect.
    const Ajv07 = require('ajv').default;
    let refusal = 'the draft-07 build accepted the 2020-12 bytes';
    try {
      new Ajv07({ strict: false }).compile(contract('FHGFF3', 'v0.6.0', true));
    } catch (error) {
      refusal = String(error.message).split('\n')[0];
    }
    assert.match(
      refusal,
      /no schema with key or ref "https:\/\/json-schema\.org\/draft\/2020-12\/schema"/,
      `a draft-07 build must be refused by the released bytes, saw: ${refusal}`,
    );
  });
});

describe('that configuration against the released bytes', () => {
  it('compiles all 17 bundled contract copies', () => {
    assert.equal(bundled.length, 17, 'the set under test is the 17 copies v0.3.0-v0.6.0 publish');
    const instance = createCompiler();
    const failures = [];
    for (const [type, release] of bundled) {
      try {
        instance.addSchema(contract(type, release), `${type}@${release}`);
      } catch (error) {
        failures.push(`${type}@${release}: ${error.message.split('\n')[0]}`);
      }
    }
    assert.deepEqual(failures, [], 'every vendored copy must compile under the declared configuration');
  });

  it('needs both strict-mode relaxations, and says so if it no longer does', () => {
    for (const key of ['strictRequired', 'strictTypes']) {
      const instance = createCompiler({ [key]: true });
      let complaint = null;
      for (const type of ['FHP', 'FHGFF3']) {
        try {
          instance.compile(contract(type, 'v0.6.0'));
        } catch (error) {
          complaint = error.message.split('\n')[0];
          break;
        }
      }
      assert.notEqual(
        complaint,
        null,
        `with ${key}: true the released bytes compiled, so the relaxation may no longer be needed - change AJV_CONFIG and docs/CAPABILITY.md in the same commit`,
      );
    }
  });

  it('rejects a month-13 date only because formats are asserted', () => {
    const record = { ...JSON.parse(readFileSync(join(ROOT, 'examples', 'minimal-predicted.fhp.json'), 'utf8')), dateCreated: '2022-13-45' };
    const asserting = createCompiler().compile(contract('FHP', 'v0.6.0'));
    const ignoring = createCompiler({ validateFormats: false }).compile(contract('FHP', 'v0.6.0'));
    assert.equal(asserting(structuredClone(record)), false, 'a bogus date must be rejected while formats are asserted');
    assert.equal(ignoring(structuredClone(record)), true, 'and the same bytes must accept it with validateFormats off, which is why the key is pinned');
  });

  it('is the instance the library compiles on, not a copy of it', () => {
    // Wiring, not just value: if src/validate.js ever builds its singleton somewhere
    // other than createCompiler(), the assertions above stop describing the library.
    const source = readFileSync(join(ROOT, 'src', 'validate.js'), 'utf8');
    assert.equal((source.match(/new Ajv2020\(/g) ?? []).length, 1, 'exactly one place may construct an ajv instance');
    assert.match(source, /new Ajv2020\(\{ \.\.\.AJV_CONFIG, \.\.\.overrides \}\)/, 'and it must spread AJV_CONFIG');
    assert.match(source, /ajv = createCompiler\(\)/, "the library's singleton must come from createCompiler()");
  });
});
