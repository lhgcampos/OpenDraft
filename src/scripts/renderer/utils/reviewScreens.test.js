import { format as formatTestName } from 'node:util';
import { describe, it } from 'node:test';
import { expect } from 'expect';
import { isEditorScreen, isProjectsScreen } from './reviewScreens.js';

describe('isProjectsScreen', () => {
  for (const row of ['/projects', '/project/abc']) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('is true for %s', ...values), () => ((path) => expect(isProjectsScreen(path)).toBe(true))(...values));
};
  for (const row of ['/', '/settings', '/project/abc/edit/s1', '/project/abc/treatment/s1', '/collab/t']) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('is false for %s', ...values), () => ((path) => expect(isProjectsScreen(path)).toBe(false))(...values));
};
});

describe('isEditorScreen', () => {
  for (const row of ['/', '/project/abc/edit/s1', '/collab/t']) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('is true for %s', ...values), () => ((path) => expect(isEditorScreen(path)).toBe(true))(...values));
};
  for (const row of ['/projects', '/project/abc', '/settings', '/project/abc/treatment/s1', '/project/abc/history/s1/h']) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('is false for %s', ...values), () => ((path) => expect(isEditorScreen(path)).toBe(false))(...values));
};
});
