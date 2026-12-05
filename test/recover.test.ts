/**
 * Recovery locates the element each error is about and accounts for every error: repeated
 * siblings share a path, and one value can fail in more than one element.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findByPath, parseXml, REFERENCE_MODEL_URL, SDC4Validator, serializeXml } from '../src/index.js';
import { recover } from '../src/recover.js';
import type { SdcError } from '../src/validate.js';

const here = dirname(fileURLToPath(import.meta.url));
const SUITE = resolve(process.env.CONFORMANCE_DIR ?? join(here, '..', '..', 'sdcvalidator', 'conformance'));
const read = (p: string) => readFileSync(join(SUITE, p), 'utf8');
const validator = new SDC4Validator({
  text: read('models/halvorsen-order/dm-h8bttbt9afwzf9zs4jhae566.xsd'),
  resolve: (location) => {
    if (location !== REFERENCE_MODEL_URL) throw new Error(`unexpected include ${location}`);
    return read('reference/sdc4.xsd');
  },
});
const ANCHOR = '<label>Line Extension Total Amount</label>';

const range = (n: number, isNormal: string, included = ['true', 'true']) =>
  `<sdc4:ReferenceRange><label>Range ${n}</label><definition>d${n}</definition>` +
  `<interval><label>Interval ${n}</label><lower_included>${included[0]}</lower_included>` +
  `<upper_included>${included[1]}</upper_included><lower_bounded>false</lower_bounded>` +
  `<upper_bounded>false</upper_bounded></interval><is-normal>${isNormal}</is-normal></sdc4:ReferenceRange>`;

const withRanges = (...ranges: string[]) => {
  const valid = read('cases/halvorsen-order/valid-1.xml');
  assert.equal(valid.split(ANCHOR).length, 2);
  return valid.replace(ANCHOR, ANCHOR + ranges.join(''));
};

const rangeBlock = (text: string, n: number) => {
  const start = text.indexOf(`<label>Range ${n}</label>`);
  return text.slice(start, text.indexOf('</sdc4:ReferenceRange>', start));
};

test('a failure in the second of two repeated elements is recovered in the second', () => {
  const r = validator.recover(withRanges(range(1, 'true'), range(2, 'maybe')));
  assert.equal(r.ok, true);
  assert.equal(r.recoveries.length, 1);
  assert.match(rangeBlock(r.text, 2), /<sdc4:INV>/);
  assert.doesNotMatch(rangeBlock(r.text, 1), /<sdc4:INV>/);
});

test('a failure in the first of two repeated elements is recovered in the first', () => {
  const r = validator.recover(withRanges(range(1, 'maybe'), range(2, 'true')));
  assert.equal(r.ok, true);
  assert.match(rangeBlock(r.text, 1), /<sdc4:INV>/);
  assert.doesNotMatch(rangeBlock(r.text, 2), /<sdc4:INV>/);
});

test('two failing elements in one value get one ExceptionalValue that lists both', () => {
  const r = validator.recover(withRanges(range(1, 'true', ['maybe', 'perhaps'])));
  const semantic = validator.validate(withRanges(range(1, 'true', ['maybe', 'perhaps']))).semantic;
  assert.equal(semantic.length, 2);
  assert.equal(r.ok, true);
  assert.equal(r.recoveries.length, 1);
  assert.deepEqual(r.recoveries[0].paths.map((p) => p.split('/').at(-1)), ['lower_included', 'upper_included']);
  assert.equal(r.text.split('<sdc4:INV>').length, 2);
});

test('every error is accounted for: covered paths plus unrecoverable equals the errors', () => {
  for (const xml of [
    withRanges(range(1, 'true', ['maybe', 'perhaps']), range(2, 'maybe')),
    withRanges(range(1, 'maybe'), range(2, 'maybe')),
  ]) {
    const errors = validator.validate(xml).semantic;
    const r = validator.recover(xml);
    const covered = r.recoveries.reduce((n, x) => n + x.paths.length, 0);
    assert.equal(covered + r.unrecoverable.length, errors.length);
  }
});

test('findByPath honours a position index and refuses a step that names more than one element', () => {
  const doc = parseXml(withRanges(range(1, 'true'), range(2, 'maybe')));
  const root = doc.documentElement!;
  const errors = validator.validate(doc).semantic;
  const path = errors[0].path;
  assert.equal(findByPath(root, path), undefined);
  const indexed = path.replace(/ReferenceRange\//, 'ReferenceRange[2]/');
  assert.equal(findByPath(root, indexed)?.textContent, 'maybe');
});

test('an error that cannot be placed is unrecoverable, never placed on a guess', () => {
  const doc = parseXml(withRanges(range(1, 'true'), range(2, 'maybe')));
  const [located] = validator.validate(doc).semantic;
  const detached: SdcError = { ...located };     // the same error without its element
  const r = recover(doc, [detached]);
  assert.equal(r.ok, false);
  assert.equal(r.unrecoverable.length, 1);
  assert.equal(serializeXml(r.record).includes('<sdc4:INV>'), false);
});
