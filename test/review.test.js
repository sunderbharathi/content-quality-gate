import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parse.js';

const blocks = (md) => parse(md, 'a.md').blocks.map((b) => [b.text, b.reviewed]);

test('a reviewer tag covers only its own list item', () => {
  for (const mark of ['-', '*']) {
    assert.deepEqual(blocks(`${mark} Give 5 mg daily.\n${mark} Walk daily. <!-- reviewed-by: Dr X -->`), [['Give 5 mg daily.', false], ['Walk daily.', true]]);
    assert.deepEqual(blocks(`${mark} Walk daily. <!-- reviewed-by: Dr X -->\n${mark} Give 5 mg daily.`), [['Walk daily.', true], ['Give 5 mg daily.', false]]);
  }
});

test('a comment opener inside inline code does not hide the rest', () => {
  assert.ok(blocks('Use `<!--` to start.\n\nGive 5 mg daily.').some(([t]) => t === 'Give 5 mg daily.'));
});
