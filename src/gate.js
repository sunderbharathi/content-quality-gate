import { parse } from './parse.js';
export { parse };

export const DEFAULTS = {
  readability: { level: 'warn', minScore: 50 },
  textWall: { level: 'warn', maxWords: 120 },
  title: { level: 'error', min: 15, max: 65 },
  description: { level: 'warn', min: 50, max: 160 },
  h1: { level: 'error' },
  alt: { level: 'error' },
  thin: { level: 'error', minWords: 300 },
  duplicate: { level: 'error', similarity: 0.6 },
  retention: { level: 'error', numbers: true, files: {} },
  health: { level: 'error', patterns: [] },
  claims: { level: 'error', ledger: null, maxAgeDays: 180 },
  hindi: { level: 'warn', maxWords: 25 },
  tamil: { level: 'warn', maxWords: 20 },
};

export function loadRules(config = {}) {
  const rules = structuredClone(DEFAULTS);
  for (const [name, value] of Object.entries(config.rules ?? {})) {
    if (!Object.hasOwn(rules, name)) throw new Error(`unknown rule "${name}"`);
    Object.assign(rules[name], value);
    if (!['error', 'warn', 'off'].includes(rules[name].level)) throw new Error(`rule "${name}": level must be error, warn or off`);
  }
  return rules;
}

const words = (s) => s.match(/[\p{L}\p{M}\p{N}]+(?:['’.,-][\p{L}\p{M}\p{N}]+)*/gu) ?? [];
const sentences = (s) => s.split(/(?<=[.!?।॥])\s+/u).filter((x) => words(x).length);
const prose = (doc) => doc.blocks.filter((b) => !b.heading);
const everything = (doc) => [doc.title, doc.description, ...doc.blocks.map((b) => b.text), ...doc.images.map((i) => i.alt ?? '')].join('\n');

function syllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '').replace(/(?<![aeiouyl])e$|(?<=[^aeiouy])ed$/, '');
  return Math.max(1, w.match(/[aeiouy]+/g)?.length ?? 0);
}

// Flesch Reading Ease over English (Latin-script) sentences only.
export function flesch(text) {
  const english = sentences(text).filter((s) => !/[\p{Script=Devanagari}\p{Script=Tamil}]/u.test(s));
  const all = english.flatMap((s) => words(s)).filter((w) => /[a-z]/i.test(w));
  if (all.length < 30) return null;
  const syl = all.reduce((n, w) => n + syllables(w), 0);
  return 206.835 - 1.015 * (all.length / english.length) - 84.6 * (syl / all.length);
}

const HEALTH = [
  /\b\d+(\.\d+)?\s?(mg|mcg|µg|ml|iu)\b/i,
  /\b(dose|dosage|dosing)\b/i,
  /\b(give|administer)\b.{0,60}\b(tablets?|capsules?|drops|medicine|paracetamol|ibuprofen|antibiotics?)\b/i,
  /\b(your (dog|cat|pet|child)|you) (likely |probably )?(has|have|is suffering from|are suffering from)\b.{0,50}\b(disease|infection|fever|diabetes|parvo\w*|cancer|allergy)\b/i,
  /\bdiagnos(e|ed|es|is)\b/i,
];

const numbers = (s) => new Set((s.match(/\d+(?:[.,]\d+)*%?/g) ?? []).map((n) => n.replaceAll(',', '')));
const fold = (s) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ');

function pageChecks(doc, path, rules, report, baseline) {
  const score = flesch(prose(doc).map((b) => b.text).join(' '));
  if (score !== null && score < rules.readability.minScore) {
    report('readability', `Flesch reading ease ${score.toFixed(1)} is below ${rules.readability.minScore}`);
  }
  for (const b of prose(doc)) {
    const n = words(b.text).length;
    if (n > rules.textWall.maxWords) report('textWall', `paragraph has ${n} words (max ${rules.textWall.maxWords})`, b.line);
  }
  for (const name of ['title', 'description']) {
    const { min, max } = rules[name], n = [...doc[name]].length;
    if (!n) report(name, `missing ${name}`);
    else if (n < min || n > max) report(name, `${name} is ${n} characters (want ${min}-${max})`);
  }
  if (doc.h1s.length !== 1) report('h1', `expected exactly one H1, found ${doc.h1s.length}`);
  for (const img of doc.images) {
    // alt="" in HTML marks a decorative image; an empty Markdown alt is treated as forgotten.
    if (img.alt === null || (!img.alt.trim() && !img.decorativeOk)) report('alt', 'image without alt text', img.line);
  }
  const count = words(doc.blocks.map((b) => b.text).join(' ')).length;
  if (count < rules.thin.minWords) report('thin', `${count} words (min ${rules.thin.minWords})`);

  const patterns = [...HEALTH, ...rules.health.patterns.map((p) => new RegExp(p, 'i'))];
  for (const b of doc.blocks) {
    if (!b.reviewed && patterns.some((p) => p.test(b.text))) {
      report('health', `dosing or diagnosis wording without a reviewer tag: "${b.text.slice(0, 60)}"`, b.line);
    }
  }
  for (const [script, rule, label] of [['Devanagari', 'hindi', 'Hindi'], ['Tamil', 'tamil', 'Tamil']]) {
    const has = new RegExp(`\\p{Script=${script}}`, 'u');
    for (const b of doc.blocks) {
      for (const s of sentences(b.text)) {
        const n = words(s).length;
        if (has.test(s) && n > rules[rule].maxWords) report(rule, `long ${label} sentence: ${n} words (max ${rules[rule].maxWords}, rough check)`, b.line);
      }
    }
  }
  retention(doc, path, rules.retention, report, baseline);
}

// With a baseline, only what the old version contained is required; without one, every listed item is.
function retention(doc, path, rule, report, baseline) {
  const now = fold(everything(doc));
  const old = baseline && fold(everything(baseline));
  const listed = rule.files[path] ?? {};
  for (const [kind, items] of [['search query', listed.queries], ['source name', listed.sources]]) {
    for (const item of items ?? []) {
      if ((!baseline || old.includes(fold(item))) && !now.includes(fold(item))) report('retention', `lost ${kind} "${item}"`);
    }
  }
  if (baseline && rule.numbers) {
    const kept = numbers(now);
    for (const n of numbers(old)) if (!kept.has(n)) report('retention', `lost number ${n}`);
  }
}

function claimChecks(docs, ledger, rule, today, add) {
  const ids = new Set();
  for (const [i, entry] of (ledger ?? []).entries()) {
    const id = entry.id ?? `#${i + 1}`;
    const bad = (msg) => add('claims', rule.ledger, `claim ${id}: ${msg}`);
    if (ids.has(id)) bad('duplicate id');
    ids.add(id);
    for (const key of ['id', 'claim', 'url', 'quote', 'checked']) if (!String(entry[key] ?? '').trim()) bad(`missing ${key}`);
    if (entry.url && !/^https?:\/\/\S+$/.test(entry.url)) bad('url must start with http:// or https://');
    if (!entry.checked) continue;
    const when = new Date(`${entry.checked}T00:00:00Z`);
    if (Number.isNaN(when.getTime()) || when.toISOString().slice(0, 10) !== entry.checked) bad('checked must be a real YYYY-MM-DD date');
    else {
      const age = Math.floor((Date.parse(today) - when) / 86400000);
      if (age < 0) bad('checked date is in the future');
      else if (age > rule.maxAgeDays) bad(`stale: checked ${age} days ago (max ${rule.maxAgeDays})`);
    }
  }
  for (const [path, doc] of docs) {
    for (const c of doc.claims) if (!ids.has(c.id)) add('claims', path, `claim "${c.id}" is not in the ledger`, c.line);
  }
}

function duplicateChecks(docs, rule, add) {
  const sets = docs.map(([path, doc]) => {
    const w = words(fold(doc.blocks.map((b) => b.text).join(' ')));
    return [path, new Set(w.slice(4).map((_, i) => w.slice(i, i + 5).join(' ')))];
  });
  sets.forEach(([path, a], i) => {
    for (const [other, b] of sets.slice(i + 1)) {
      let shared = 0;
      for (const s of a) if (b.has(s)) shared++;
      const sim = shared / (a.size + b.size - shared);
      if (shared && sim >= rule.similarity) add('duplicate', path, `${Math.round(sim * 100)}% similar to ${other}`);
    }
  });
}

// pages and baseline: [{ path, source }]
export function run({ pages, baseline = null, config = {}, ledger = null, today = new Date().toISOString().slice(0, 10) }) {
  const rules = loadRules(config);
  const findings = [];
  const add = (rule, file, message, line) => {
    const { level } = rules[rule];
    if (level !== 'off') findings.push({ level, rule, file, line: line ?? null, message });
  };
  const docs = pages.map((p) => [p.path, parse(p.source, p.path)]);
  const old = new Map((baseline ?? []).map((p) => [p.path, parse(p.source, p.path)]));
  for (const [path, doc] of docs) {
    pageChecks(doc, path, rules, (rule, msg, line) => add(rule, path, msg, line), old.get(path));
  }
  const present = new Set(docs.map(([path]) => path));
  for (const path of old.keys()) if (!present.has(path)) add('retention', path, 'page in baseline is missing');
  for (const path of Object.keys(rules.retention.files)) {
    if (!present.has(path) && !old.has(path)) add('retention', path, 'listed in retention.files but no such page');
  }
  claimChecks(docs, ledger, rules.claims, today, add);
  duplicateChecks(docs, rules.duplicate, add);
  return findings;
}
