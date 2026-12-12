import { describe, it } from 'node:test';
import { expect } from 'expect';
import { READING_COPY } from './readingCopy.js';

describe('a reading copy', () => {
  it('hides the writer’s marks but leaves the title page and locked page labels to the writer', () => {
    expect(READING_COPY).not.toHaveProperty('includeTitlePage');
    expect(READING_COPY).not.toHaveProperty('pageLabels');
    expect(READING_COPY).toMatchObject({ sceneNumbersVisible: false, showRevisionMarks: false });
  });
});
