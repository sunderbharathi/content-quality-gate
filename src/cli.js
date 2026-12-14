#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadRules, run } from './gate.js';

const HELP = `Usage: content-quality-gate <file-or-dir> [options]
  --config <file>     JSON rule config (default: ./gate.config.json if present)
  --baseline <path>   previous version, for query retention
  --today <date>      YYYY-MM-DD used for claim staleness
  --json              machine-readable output
Exit codes: 0 no errors, 1 errors found, 2 bad usage or config`;

const CONTENT = /\.(md|markdown|html?)$/i;
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules' || e.name.startsWith('.')) return [];
    const full = join(dir, e.name);
    return e.isDirectory() ? walk(full) : CONTENT.test(e.name) ? [full] : [];
  });
}
// Page paths are relative to the given directory, with forward slashes on every OS.
function load(target) {
  const isDir = statSync(target).isDirectory();
  return (isDir ? walk(target) : [target]).sort().map((file) => ({
    path: isDir ? relative(target, file).replaceAll('\\', '/') : basename(file),
    source: readFileSync(file, 'utf8'),
  }));
}
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: 'string' }, baseline: { type: 'string' }, today: { type: 'string' },
      json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) console.log(HELP);
  else {
    if (positionals.length !== 1) throw new Error(HELP);
    if (values.today && Number.isNaN(Date.parse(values.today))) throw new Error('--today must be YYYY-MM-DD');
    const configFile = values.config ?? (existsSync('gate.config.json') ? 'gate.config.json' : null);
    const config = configFile ? readJson(configFile) : {};
    const rules = loadRules(config);
    const ledgerName = rules.claims.ledger;
    const ledger = ledgerName ? readJson(resolve(dirname(configFile), ledgerName)) : null;
    const pages = load(positionals[0]);
    if (!pages.length) throw new Error('no .md or .html files found');
    let baseline = values.baseline ? load(values.baseline) : null;
    // Two single files are the same page even if their names differ.
    if (baseline && !statSync(values.baseline).isDirectory() && !statSync(positionals[0]).isDirectory()) baseline[0].path = pages[0].path;

    const findings = run({ pages, baseline, config, ledger, today: values.today });
    const errors = findings.filter((f) => f.level === 'error').length;
    const warnings = findings.length - errors;
    if (values.json) console.log(JSON.stringify({ pages: pages.length, errors, warnings, findings }, null, 2));
    else {
      for (const f of findings) console.log(`${f.level.padEnd(5)} ${f.file}${f.line ? `:${f.line}` : ''} [${f.rule}] ${f.message}`);
      console.log(`\n${pages.length} page(s): ${errors} error(s), ${warnings} warning(s)`);
    }
    process.exitCode = errors ? 1 : 0;
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 2;
}
