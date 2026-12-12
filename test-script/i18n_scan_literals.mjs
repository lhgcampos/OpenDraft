#!/usr/bin/env node
/**
 * Finds user-visible English still written into the UI code instead of being
 * looked up with t().
 *
 *   node test-script/i18n_scan_literals.mjs            # summary per file
 *   node test-script/i18n_scan_literals.mjs --all      # every hit
 *   node test-script/i18n_scan_literals.mjs --file src/scripts/renderer/components/Toast.jsx
 *   node test-script/i18n_scan_literals.mjs --max 0    # exit 1 if any hit (CI gate)
 *
 * What it flags (in .js/.jsx under src/scripts/renderer, tests excluded):
 *   - JSX text with letters:           <button>Save</button>
 *   - string-literal UI attributes:    title="Save"  placeholder='…'  aria-label=…
 *   - the same attributes given as {'…'} or {`…`} without ${}
 *   - object properties such as { label: 'Save', title: '…' }
 *   - toast / confirm / alert calls with a literal string
 *
 * Opt out on purpose (brand names, font names, code samples, release notes):
 *   // i18n-ignore            on the line, or the line above
 *   i18n-ignore-start / i18n-ignore-end   around a block (also inside {/* … *​/})
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
const SKIP_DIRS = ['node_modules', 'locales', 'test', '__snapshots__', 'i18n'];

const ROOT = path.resolve('src/scripts/renderer');
const ATTRS = new Set([
  'title', 'placeholder', 'aria-label', 'aria-description', 'alt', 'label',
  'tooltip', 'description', 'helperText', 'text', 'heading', 'subtitle', 'hint',
  'emptyText', 'emptyLabel', 'confirmLabel', 'cancelLabel', 'message',
]);
const CALLS = new Set(['showToast', 'confirm', 'alert', 'prompt']);
// Object properties that carry words a writer reads: { label: 'Save' }.
const PROPS = new Set(['label', 'title', 'description', 'tooltip', 'placeholder', 'hint', 'heading', 'subtitle', 'message', 'text', 'tip', 'helperText', 'emptyText', 'confirmLabel']);

// Files whose English is data or runs before translation can: reported as
// intentional, not as hits. Anything else must use t() or carry an i18n-ignore.
const DATA_FILES = [
  // Built-in template definitions: `name`/`label` are stored in documents and
  // compared by value. Components display them through utils/templateLabels.js.
  /\/stores\/templates\//, /\/stores\/industryStandardTemplate\.js$/, /\/stores\/formattingTypes\.js$/,
  // The "failed to start" overlay: shown when the app could not even start, so
  // translations may not have loaded.
  /\/main\.jsx$/,
];

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.includes(e.name)) walk(p, out); }
    else if (/\.jsx?$/.test(e.name) && !/\.(test|d)\./.test(e.name)) out.push(p);
  }
  return out;
}

// Text that is not a sentence a translator needs: symbols, entities, single
// characters, numbers, code-ish tokens.
function looksTranslatable(raw) {
  const s = raw.replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return false;
  const letters = (s.match(/\p{L}/gu) || []).length;
  if (letters < 2) return false;
  if (/^[\w.\-/:#@%+]+$/.test(s) && !/[a-z]{3,}\s/i.test(s) && /[\d_./:#@]/.test(s)) return false; // ids, paths, versions
  return true;
}

function scan(file) {
  const src = fs.readFileSync(file, 'utf8');
  const lines = src.split('\n');
  const ignored = new Set();
  let inBlock = false;
  lines.forEach((l, i) => {
    if (/i18n-ignore-start/.test(l)) inBlock = true;
    if (inBlock || /i18n-ignore(?!-)/.test(l)) { ignored.add(i); if (/i18n-ignore(?!-)/.test(l) && !inBlock) ignored.add(i + 1); }
    if (/i18n-ignore-end/.test(l)) inBlock = false;
  });
  const ast = parse(src, { sourceType: 'module', plugins: ['jsx'] });
  const hits = [];
  const add = (node, kind, text) => {
    const { line } = node.loc.start;
    if (ignored.has(line - 1)) return;
    hits.push({ file: path.relative(process.cwd(), file), line, kind, text: text.replace(/\s+/g, ' ').trim().slice(0, 90) });
  };
  const literalOf = node => {
    if (node?.type === 'JSXExpressionContainer') return literalOf(node.expression);
    if (node?.type === 'StringLiteral') return node.value;
    if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
    return null;
  };
  const recordLiteral = (node, kind, value) => {
    const text = literalOf(value);
    if (text && looksTranslatable(text)) add(node, kind, text);
  };
  function visit(node) {
    switch (node.type) {
      case 'JSXText':
        if (looksTranslatable(node.value)) add(node, 'text', node.value);
        break;
      case 'JSXAttribute':
        if (ATTRS.has(node.name.name)) recordLiteral(node, 'attr:' + node.name.name, node.value);
        break;
      case 'ObjectProperty': {
        const property = node.key.name ?? node.key.value;
        if (PROPS.has(property) && !node.computed) recordLiteral(node, 'prop:' + property, node.value);
        break;
      }
      case 'CallExpression':
        if (CALLS.has(node.callee.name) && node.arguments.length) {
          recordLiteral(node.arguments[0], 'call:' + node.callee.name, node.arguments[0]);
        }
        break;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(child => { if (child?.type) visit(child); });
      else if (value?.type) visit(value);
    }
  }
  visit(ast.program);
  return hits;
}

const only = opt('--file');
const files = only ? [path.resolve(only)] : walk(ROOT).filter((f) => !DATA_FILES.some((re) => re.test(f)));
const all = files.flatMap(scan);
const byFile = new Map();
for (const h of all) byFile.set(h.file, (byFile.get(h.file) || 0) + 1);

if (flag('--all') || only) {
  for (const h of all) console.log(`${h.file}:${h.line}  [${h.kind}]  ${h.text}`);
  console.log('');
}
const rows = [...byFile.entries()].sort((a, b) => b[1] - a[1]);
if (!only) for (const [f, c] of rows.slice(0, flag('--all') ? rows.length : 40)) console.log(String(c).padStart(5), f);
console.log(`\n${all.length} literal(s) in ${byFile.size} file(s) of ${files.length}`);
const max = opt('--max');
if (max !== undefined && all.length > Number(max)) process.exit(1);
