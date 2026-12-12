/**
 * Real components, rendered in every language.
 *
 * The locale tests prove the files are well-formed; this proves they work where
 * they are used: a component renders without throwing, shows no raw key
 * ("dialogs:quota.title") or unfilled "{{placeholder}}", differs from English,
 * and — for Russian, Arabic and Persian — is actually in that script.
 *
 * Server-side rendering needs no DOM, so it runs in the plain node environment.
 */
import { describe, it, afterEach } from 'node:test';
import { expect } from 'expect';
import { createElement, } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setLanguage, LANGUAGES, } from './index.js';
import WelcomeDialog from '../components/WelcomeDialog.jsx';
import QuotaExceededDialog from '../components/QuotaExceededDialog.jsx';
import DeleteEmptyProjectDialog from '../components/DeleteEmptyProjectDialog.jsx';
import DocumentOpenElsewhereDialog from '../components/DocumentOpenElsewhereDialog.jsx';

const noop = () => {};

const CASES = [
  ['WelcomeDialog', WelcomeDialog , { onChoice: noop }],
  [
    'QuotaExceededDialog',
    QuotaExceededDialog ,
    { detail: { error: 'quota_exceeded', message: 'x', current_plan: 'free', limit: 3, current: 3 }, onClose: noop },
  ],
  [
    'DeleteEmptyProjectDialog',
    DeleteEmptyProjectDialog ,
    { projectName: 'Demo', source: 'local', deletedScriptTitle: 'Pilot', versionCount: 3, folderPath: null, onKeep: noop, onDelete: async () => {} },
  ],
  [
    'DocumentOpenElsewhereDialog',
    DocumentOpenElsewhereDialog ,
    { other: { label: 'main', title: 'Pilot' }, documentTitle: 'Pilot', onSwitch: noop, onOpenAnyway: noop },
  ],
];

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

const RAW_KEY = /\b(common|menu|editor|toolbar|format|projects|templates|story|settings|backup|collab|dialogs|tools|messages|addons):[A-Za-z0-9_.]+/;

async function render(code, Component, props) {
  await setLanguage(code);
  return renderToStaticMarkup(createElement(Component , props));
}

afterEach(async () => {
  await setLanguage('en');
});

for (const [name, Component, props] of CASES) {
  describe(name, () => {
    it('renders in English', async () => {
      const html = await render('en', Component, props);
      expect(html.length).toBeGreaterThan(50);
      expect(html).not.toMatch(RAW_KEY);
      expect(html).not.toContain('{{');
    });

    for (const { code, englishName } of LANGUAGES.filter((language) => language.code !== 'en')) {
      it(`renders a translated, complete interface in ${englishName}`, async () => {
        const en = await render('en', Component, props);
        const html = await render(code, Component, props);
        expect(html).not.toMatch(RAW_KEY);
        expect(html).not.toContain('{{');
        expect(html).not.toContain('undefined');
        expect(html).not.toBe(en);
        const script = SCRIPT[code];
        if (script) expect(html.replace(/<[^>]+>/g, '')).toMatch(script);
      });
    }
  });
}
