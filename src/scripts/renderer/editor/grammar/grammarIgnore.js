// Per-document ignore state for grammar issues.
// Mirrors the spellChecker ignore pattern (see ../spellchecker.ts).
//
// Two scopes:
//   - ignoredOnce: a single occurrence at a specific context, identified by
//     a fingerprint of the surrounding text (so it survives reordering).
//   - ignoredRules (per-document): suppress every occurrence of a category
//     for the rest of the doc lifetime. Persisted alongside _ignoredWords.
//
// Per-rule disable for ALL documents lives in editorStore.grammarRulesEnabled.

export class GrammarIgnore {
   ignoredOnce = new Set();
   ignoredRules = new Set();

  static buildContextKey(text, matchIndex, length) {
    const before = text.slice(Math.max(0, matchIndex - 20), matchIndex);
    const after = text.slice(matchIndex + length, matchIndex + length + 20);
    return `${before}>><<${after}`;
  }

  isIgnoredOnce(ruleId, contextKey) {
    return this.ignoredOnce.has(`${ruleId}|${contextKey}`);
  }

  ignoreOnce(ruleId, contextKey) {
    this.ignoredOnce.add(`${ruleId}|${contextKey}`);
  }

  isRuleIgnored(ruleId) {
    return this.ignoredRules.has(ruleId);
  }

  ignoreRuleForDoc(ruleId) {
    this.ignoredRules.add(ruleId);
  }

  unignoreRuleForDoc(ruleId) {
    this.ignoredRules.delete(ruleId);
  }

  getIgnoredOnce() {
    return [...this.ignoredOnce];
  }

  setIgnoredOnce(entries) {
    this.ignoredOnce.clear();
    for (const e of entries) this.ignoredOnce.add(e);
  }

  getIgnoredRules() {
    return [...this.ignoredRules];
  }

  setIgnoredRules(rules) {
    this.ignoredRules.clear();
    for (const r of rules) this.ignoredRules.add(r);
  }
}

export const grammarIgnore = new GrammarIgnore();
