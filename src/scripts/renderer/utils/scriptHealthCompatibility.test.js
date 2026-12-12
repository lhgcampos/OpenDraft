let testRun = 0;
import { afterEach, describe, it } from 'node:test';
import { expect } from 'expect';
import { getSchema } from '@tiptap/core';
import { testExtensions, block, doc as jsonDoc } from "../test/screenplaySchema.js";

const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter');
const schema = getSchema(testExtensions);

afterEach(() => {
  Object.defineProperty(Intl, 'Segmenter', descriptor);
  testRun++;
});

describe('Script Health without Intl.Segmenter', () => {
  it('imports and analyzes when the API is absent at application startup', async () => {
    Reflect.deleteProperty(Intl, 'Segmenter');
    testRun++;
    const { analyzeScriptHealth } = await import(`./scriptHealth.js?test-run=${testRun}`);
    const text = 'a'.repeat(179) + '😀' + 'trailing text';
    const document = schema.nodeFromJSON(jsonDoc(block('dialogue', text)));
    const findings = analyzeScriptHealth(document, {
      numbering: {}, sceneNumbersVisible: true, dialogueChecks: true, notes: [],
    });
    expect(findings[0].excerpt).toBe('a'.repeat(179) + '😀');
    expect(findings[0].excerpt).not.toContain('\ufffd');
  });

  it('uses a bounded code-point fallback for combined characters and emoji sequences', async () => {
    Reflect.deleteProperty(Intl, 'Segmenter');
    testRun++;
    const { takeCharacters, graphemeSegmenter } = await import(`./textSegmentation.js?test-run=${testRun}`);
    expect(graphemeSegmenter).toBeNull();
    for (const text of ['कि'.repeat(100), '👨‍👩‍👧‍👦'.repeat(40), 'e\u0301'.repeat(100)]) {
      const result = takeCharacters(text, 180);
      expect(result).toBe(Array.from(text).slice(0, 180).join(''));
      expect(new TextDecoder().decode(new TextEncoder().encode(result))).toBe(result);
    }
    expect(takeCharacters('😀', 0)).toBe('');
  });

  it('keeps available grapheme boundaries and handles short or empty input', async () => {
    const { takeCharacters } = await import(`./textSegmentation.js?test-run=${testRun}`);
    expect(takeCharacters('a👨‍👩‍👧‍👦b', 2)).toBe('a👨‍👩‍👧‍👦');
    expect(takeCharacters('', 180)).toBe('');
    expect(takeCharacters('short', 180)).toBe('short');
  });
});
