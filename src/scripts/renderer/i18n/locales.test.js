/**
 * Every shipped language is complete and well-formed.
 *
 * Fails, with the exact keys, when a language is missing a file or a key, has
 * a key English does not, drops or invents a {{placeholder}} or <tag>, lacks a
 * plural form its language needs, leaves a value empty — or leaves text
 * untranslated. See docs/i18n.md.
 */
import { describe, it } from 'node:test';
import { expect } from 'expect';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANGUAGES } from './languages.js';
import { NAMESPACES, resources } from './resources.js';
import { checkNamespace, flatten, scriptCoverage, } from './localeCheck.js';
import reviewedSame from './sameAsEnglish.json' with { type: 'json' };

const LOCALES = join(import.meta.dirname, '..', 'locales');

const read = (code, ns) => JSON.parse(readFileSync(join(LOCALES, code, `${ns}.json`), 'utf8')) ;

/** Words that are names, not language: they may stay as they are in a translation. */
const KEEP = new Set([
  'opendraft', 'final', 'draft', 'fountain', 'fdx', 'pdf', 'docx', 'html', 'csv', 'txt', 'rtf', 'json', 'xml', 'yaml', 'markdown',
  'celtx', 'highland', 'writerduet', 'scrivener', 'google', 'apple', 'icloud', 'onedrive', 'dropbox', 'github', 'ios', 'android',
  'windows', 'macos', 'linux', 'ipad', 'iphone', 'openai', 'anthropic', 'claude', 'ollama', 'kokoro', 'harper', 'whisper',
  'wikipedia', 'imdb', 'hunspell', 'unicode', 'utf', 'mac', 'web', 'api', 'url', 'wifi', 'qr', 'pro', 'sides',
  'courier', 'prime', 'arial', 'times', 'roman', 'helvetica', 'calibri', 'verdana', 'georgia',
]);

/**
 * Strings that are the same word in English and in that language (French
 * "Dialogue", Spanish "Color", Portuguese "Layout"…). Each was read and
 * approved; a NEW string left in English is still caught. Add to
 * sameAsEnglish.json only after checking the word really is the right one.
 */
const REVIEWED = reviewedSame ;

function sameAsEnglishOk(en) {
  const words = en.replace(/\{\{[^}]*\}\}/g, '').replace(/<[^>]+>/g, '').match(/\p{L}{3,}/gu) ?? [];
  return words.every((w) => KEEP.has(w.toLowerCase()));
}

const SCRIPT = {
  ru: /\p{Script=Cyrillic}/u,
  ar: /\p{Script=Arabic}/u,
  fa: /\p{Script=Arabic}/u,
  ur: /\p{Script=Arabic}/u,
  hi: /\p{Script=Devanagari}/u,
  mr: /\p{Script=Devanagari}/u,
  bn: /\p{Script=Bengali}/u,
  gu: /\p{Script=Gujarati}/u,
  pa: /\p{Script=Gurmukhi}/u,
  or: /\p{Script=Oriya}/u,
  ta: /\p{Script=Tamil}/u,
  te: /\p{Script=Telugu}/u,
  kn: /\p{Script=Kannada}/u,
  ml: /\p{Script=Malayalam}/u,
};

describe('English source', () => {
  it('has a file for every namespace, and no stray ones', () => {
    const files = readdirSync(join(LOCALES, 'en')).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    expect(files).toEqual([...NAMESPACES].sort());
  });

  for (const ns of NAMESPACES) {
    it(`${ns} has only string values and no empty text`, () => {
      const flat = flatten(resources[ns]);
      const empty = Object.entries(flat).filter(([, value]) => value.trim() === '').map(([key]) => key);
      expect(empty).toEqual([]);
    });
  }

  it('gives every plural key both _one and _other', () => {
    const bad = [];
    for (const ns of NAMESPACES) {
      const keys = Object.keys(flatten(resources[ns] ));
      for (const k of keys) {
        const m = /^(.*)_(one|other)$/.exec(k);
        if (m && !keys.includes(`${m[1]}_${m[2] === 'one' ? 'other' : 'one'}`)) bad.push(`${ns}:${k}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

for (const { code, englishName } of LANGUAGES.filter((language) => language.code !== 'en')) {
  describe(`${englishName} (${code})`, () => {
    it('has a file for every namespace', () => {
      const missing = NAMESPACES.filter((ns) => !existsSync(join(LOCALES, code, `${ns}.json`)));
      expect(missing).toEqual([]);
    });

    it('has no namespace file English lacks', () => {
      const dir = join(LOCALES, code);
      const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')) : [];
      expect(files.filter((f) => !NAMESPACES.includes(f))).toEqual([]);
    });

    for (const ns of NAMESPACES) {
      it(`${ns} matches English key for key`, () => {
        if (!existsSync(join(LOCALES, code, `${ns}.json`))) throw new Error(`locales/${code}/${ns}.json does not exist`);
        const problems = checkNamespace(ns, resources[ns], read(code, ns), {
          lang: code,
          sameAsEnglishOk: (en, key) => sameAsEnglishOk(en) || (REVIEWED[code] ?? []).includes(`${ns}:${key}`),
        });
        expect(problems.slice(0, 25)).toEqual([]);
      });
    }

    if (SCRIPT[code]) {
      it(`is written in its own script (${code})`, () => {
        let total = 0;
        let hit = 0;
        for (const ns of NAMESPACES) {
          if (!existsSync(join(LOCALES, code, `${ns}.json`))) continue;
          const coverage = scriptCoverage(flatten(read(code, ns)), SCRIPT[code], flatten(resources[ns]));
          total += coverage.total;
          hit += coverage.hit;
        }
        expect(total).toBeGreaterThan(0);
        expect(hit / total).toBeGreaterThan(0.97);
      });
    }
  });
}
