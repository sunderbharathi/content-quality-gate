import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { flesch, parse, run } from '../src/gate.js';

const off = (...keep) => Object.fromEntries(
  ['readability', 'textWall', 'title', 'description', 'h1', 'alt', 'thin', 'duplicate', 'retention', 'health', 'claims', 'hindi', 'tamil']
    .filter((r) => !keep.includes(r)).map((r) => [r, { level: 'off' }]));
const check = (rule, source, extra = {}, settings = {}) => run({
  pages: [{ path: 'a.md', source }], ...extra, config: { rules: { ...off(rule), [rule]: settings } },
}).map((f) => f.message);

test('parses Markdown front matter, headings, images and skips code', () => {
  const d = parse('---\ntitle: "Hello"\n---\n# Head\n\n```\ngive 5 mg\n```\n![](x.png)\nBody [link](http://x.test).\r\n', 'a.md');
  assert.equal(d.title, 'Hello');
  assert.deepEqual(d.h1s, ['Head']);
  assert.equal(d.images.length, 1);
  assert.deepEqual(d.blocks.map((b) => b.text), ['Head', 'Body link.']);
});

test('parses HTML, ignores script and nav, keeps line numbers', () => {
  const d = parse('<title>T &amp; U</title>\n<meta name="description" content="D">\n<nav>menu</nav><script>1<2</script>\n<h1>H <b>x</b></h1><p>Para</p><img src=a alt="">', 'a.html');
  assert.equal(d.title, 'T & U');
  assert.equal(d.description, 'D');
  assert.deepEqual(d.blocks.map((b) => [b.text, b.line]), [['H x', 4], ['Para', 4]]);
  assert.equal(d.images[0].alt, '');
});

test('readability and text walls', () => {
  assert.ok(flesch('The dog sat on the mat. '.repeat(8)) > 90);
  assert.equal(flesch('Too short.'), null);
  const hard = 'Organisational interoperability considerations necessitate comprehensive evaluation. '.repeat(8);
  assert.match(check('readability', hard)[0], /Flesch/);
  assert.match(check('textWall', 'word '.repeat(121))[0], /121 words/);
});

test('SEO checks', () => {
  assert.equal(check('title', 'x')[0], 'missing title');
  assert.match(check('description', '---\ndescription: short\n---\n')[0], /5 characters/);
  assert.match(check('h1', '# A\n\n# B')[0], /found 2/);
  assert.equal(check('alt', '![](a.png) ![ok](b.png)').length, 1);
});

test('thin and near-duplicate pages', () => {
  assert.match(check('thin', 'only four words here')[0], /4 words/);
  const source = 'one two three four five six seven eight nine ten';
  const found = run({ pages: [{ path: 'a.md', source }, { path: 'b.md', source: `${source} eleven` }, { path: 'c.md', source: 'a completely different page about other things' }], config: { rules: off('duplicate') } });
  assert.deepEqual(found.map((f) => [f.file, f.message]), [['a.md', '86% similar to b.md']]);
});

test('retention catches lost queries, sources and numbers', () => {
  const settings = { files: { 'a.md': { queries: ['best puppy food', 'never there'], sources: ['Example Institute'] } } };
  const baseline = [{ path: 'a.md', source: 'Best puppy food: 1,200 kcal, 30% protein. Example Institute.' }];
  assert.deepEqual(check('retention', 'Puppy meals: 1200 kcal.', { baseline }, settings),
    ['lost search query "best puppy food"', 'lost source name "Example Institute"', 'lost number 30%']);
  assert.equal(check('retention', 'nothing', {}, settings).length, 3);
});

test('a deleted baseline page is reported', () => {
  assert.deepEqual(check('retention', 'x', { baseline: [{ path: 'gone.md', source: 'x' }] }), ['page in baseline is missing']);
});

test('health tripwire respects the reviewer tag', () => {
  assert.equal(check('health', 'Give 5 mg twice a day.').length, 1);
  assert.equal(check('health', 'Your dog probably has a skin infection.').length, 1);
  assert.equal(check('health', '<!-- reviewed-by: A. Reviewer -->\n\nGive 5 mg twice a day.').length, 0);
  assert.equal(check('health', '<!-- reviewed-by: A -->\nGive 5 mg.\n\nGive 9 mg.').length, 1);
  assert.equal(check('health', 'Walk the dog daily.').length, 0);
});

test('claim ledger', () => {
  const ok = { id: 'ok', claim: 'c', url: 'https://example.org', quote: 'q', checked: '2026-01-01' };
  const ledger = [ok, { ...ok, id: 'old', checked: '2025-01-01' }, { id: 'bad', checked: '2026-02-30' }];
  const out = check('claims', 'A <!-- claim: ok --> B <!-- claim: nope -->', { ledger, today: '2026-02-01' });
  for (const want of [/old: stale/, /bad: missing url/, /bad: checked must be/, /"nope" is not in the ledger/]) assert.ok(out.some((m) => want.test(m)), String(want));
  assert.ok(!out.some((m) => m.startsWith('claim ok:')));
});

test('Hindi and Tamil sentence length', () => {
  assert.equal(check('hindi', `${'शब्द '.repeat(26)}। छोटा वाक्य।`).length, 1);
  assert.equal(check('tamil', `${'சொல் '.repeat(21)}.`).length, 1);
  assert.equal(check('tamil', 'சிறிய வாக்கியம்.').length, 0);
});

test('levels and unknown rules', () => {
  const [f] = run({ pages: [{ path: 'a.md', source: 'x' }], config: { rules: { ...off('thin'), thin: { level: 'warn' } } } });
  assert.equal(f.level, 'warn');
  assert.throws(() => run({ pages: [], config: { rules: { typo: {} } } }), /unknown rule/);
});

test('CLI exit codes', () => {
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const bad = spawnSync(process.execPath, [cli, 'examples/content', '--baseline', 'examples/before', '--today', '2026-06-01', '--json'], { cwd, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.ok(JSON.parse(bad.stdout).errors > 0);
  assert.equal(spawnSync(process.execPath, [cli], { cwd }).status, 2);
  assert.match(execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' }), /Usage/);
});
