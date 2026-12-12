import { t } from '../../i18n/index.js';

// Stable category ids. These are harper's lint_kind() values, kept in a
// closed set so the rules UI can render them and "Disable rule" persists
// across harper upgrades.
export const HARPER_CATEGORIES = [
  'Agreement',
  'Grammar',
  'Capitalization',
  'Repetition',
  'Punctuation',
  'WordChoice',
  'Readability',
  'Typo',
  'Spelling',
  'Style',
  'Enhancement',
  'Formatting',
  'Regionalism',
  'Miscellaneous',
] ;


export const HARPER_CATEGORY_META


 = {
  Agreement: {
    get label() { return t('messages:grammar.harper.Agreement.label'); },
    severity: 'grammar',
    get description() { return t('messages:grammar.harper.Agreement.description'); },
  },
  Grammar: {
    get label() { return t('messages:grammar.harper.Grammar.label'); },
    severity: 'grammar',
    get description() { return t('messages:grammar.harper.Grammar.description'); },
  },
  Capitalization: {
    get label() { return t('messages:grammar.harper.Capitalization.label'); },
    severity: 'grammar',
    get description() { return t('messages:grammar.harper.Capitalization.description'); },
  },
  Repetition: {
    get label() { return t('messages:grammar.harper.Repetition.label'); },
    severity: 'grammar',
    get description() { return t('messages:grammar.harper.Repetition.description'); },
  },
  Punctuation: {
    get label() { return t('messages:grammar.harper.Punctuation.label'); },
    severity: 'grammar',
    get description() { return t('messages:grammar.harper.Punctuation.description'); },
  },
  WordChoice: {
    get label() { return t('messages:grammar.harper.WordChoice.label'); },
    severity: 'style',
    get description() { return t('messages:grammar.harper.WordChoice.description'); },
  },
  Readability: {
    get label() { return t('messages:grammar.harper.Readability.label'); },
    severity: 'style',
    get description() { return t('messages:grammar.harper.Readability.description'); },
  },
  Typo: {
    get label() { return t('messages:grammar.harper.Typo.label'); },
    severity: 'grammar',
    get description() { return t('messages:grammar.harper.Typo.description'); },
  },
  Spelling: {
    get label() { return t('messages:grammar.harper.Spelling.label'); },
    severity: 'grammar',
    get description() { return t('messages:grammar.harper.Spelling.description'); },
  },
  Style: {
    get label() { return t('messages:grammar.harper.Style.label'); },
    severity: 'style',
    get description() { return t('messages:grammar.harper.Style.description'); },
  },
  Enhancement: {
    get label() { return t('messages:grammar.harper.Enhancement.label'); },
    severity: 'style',
    get description() { return t('messages:grammar.harper.Enhancement.description'); },
  },
  Formatting: {
    get label() { return t('messages:grammar.harper.Formatting.label'); },
    severity: 'style',
    get description() { return t('messages:grammar.harper.Formatting.description'); },
  },
  Regionalism: {
    get label() { return t('messages:grammar.harper.Regionalism.label'); },
    severity: 'style',
    get description() { return t('messages:grammar.harper.Regionalism.description'); },
  },
  Miscellaneous: {
    get label() { return t('messages:grammar.harper.Miscellaneous.label'); },
    severity: 'grammar',
    get description() { return t('messages:grammar.harper.Miscellaneous.description'); },
  },
};

const HARPER_CATEGORY_SET = new Set(HARPER_CATEGORIES);


let linterPromise = null;

async function getLinter() {
  if (linterPromise) return linterPromise;
  linterPromise = (async () => {
    // Dynamic imports so harper's WASM only loads when grammar is enabled.
    // WorkerLinter offloads linting to a Web Worker, which keeps the editor
    // responsive on long documents.
    const [{ WorkerLinter }, { binary }] = await Promise.all([
      import('harper.js'),
      import('harper.js/binary'),
    ]);
    const linter = new WorkerLinter({ binary }) ;
    await linter.setup();
    return linter;
  })();
  // If init fails, drop the cached promise so a later call retries.
  linterPromise.catch(() => { linterPromise = null; });
  return linterPromise;
}

/**
 * Run harper over a single text block.
 *
 * @param text       Plain text of the block.
 * @param baseOffset ProseMirror doc position of text[0].
 * @param signal     AbortSignal — if aborted, returns [] without dispatching.
 */
export async function runHarper(
  text,
  baseOffset,
  signal,
) {
  if (!text.trim()) return [];
  if (signal.aborted) return [];

  let linter;
  try {
    linter = await getLinter();
  } catch (err) {
    console.error('runHarper: failed to load harper linter', err);
    return [];
  }
  if (signal.aborted) return [];

  let lints;
  try {
    lints = await linter.lint(text, { language: 'plaintext' });
  } catch (err) {
    console.error('runHarper: linter.lint failed', err);
    return [];
  }
  if (signal.aborted) return [];

  const issues = [];
  for (const lint of lints) {
    let kind;
    let span;
    let message;
    let suggestions;
    try {
      kind = lint.lint_kind();
      span = lint.span();
      message = lint.message();
      suggestions = lint.suggestions().map((s) => s.get_replacement_text());
    } catch (err) {
      // Lint objects are WASM-backed and become invalid once their parent
      // run is garbage-collected; skip any that fail to read.
      console.warn('runHarper: failed to read lint', err);
      continue;
    }
    if (typeof span.start !== 'number' || typeof span.end !== 'number') continue;
    if (span.end <= span.start) continue;

    // Unknown kinds (harper may add new ones in future versions) still get
    // surfaced, bucketed under "Miscellaneous" so the rules panel can toggle
    // them.
    const ruleId = HARPER_CATEGORY_SET.has(kind) ? kind : 'Miscellaneous';
    const meta = HARPER_CATEGORY_META[ruleId ];

    issues.push({
      from: baseOffset + span.start,
      to: baseOffset + span.end,
      message,
      ruleId,
      severity: meta.severity,
      suggestions: suggestions.length > 0 ? suggestions : undefined,
    });
  }
  return issues;
}
