import { ModuleMocker } from 'jest-mock';
const testMocks = new ModuleMocker(globalThis);
import { install } from '@sinonjs/fake-timers';
let clock;
import { format as formatTestName } from 'node:util';
import { afterEach, it } from 'node:test';
import { expect } from 'expect';
import { recoverRejectedCollaboration } from './rejectedCollabRecovery.js';
const doc = { type: 'doc', content: [{ type: 'action', content: [{ type: 'text', text: 'Unsynced local edits' }] }] };
afterEach(() => clock.uninstall());
for (const row of [true, false]) {
  const values = Array.isArray(row) ? row : [row];
  it(formatTestName('retains local edits after a refused reconnect (host=%s)', ...values), () => (async isHost => {
  clock = install({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const state = { projectId: 'project' , scriptId: 'script' , title: 'My screenplay', collaborating: true, unsaved: false, restored: null  };
  const preserve = testMocks.fn(); const disconnect = testMocks.fn();
  recoverRejectedCollaboration({
    isHost, projectId: state.projectId, scriptId: state.scriptId, doc,
    preserve, disconnect, isCurrent: () => true,
    leave: () => { state.collaborating = false; },
    clearGuestProject: () => { state.projectId = null; state.scriptId = null; state.title = 'Untitled Screenplay'; },
    markUnsaved: () => { state.unsaved = true; },
    remount: () => { state.restored = preserve.mock.lastCall?.[0]; },
  });
  expect(disconnect).toHaveBeenCalledTimes(1);
  await clock.runAllAsync();
  expect(state).toEqual({ projectId: isHost ? 'project' : null, scriptId: isHost ? 'script' : null, title: isHost ? 'My screenplay' : 'Untitled Screenplay', collaborating: false, unsaved: true, restored: doc });
  expect(preserve).toHaveBeenCalledTimes(1);
  expect(preserve).toHaveBeenCalledWith(doc, isHost ? 'project' : null, isHost ? 'script' : null);
})(...values));
};
it('cannot tear down a replacement session when deferred recovery runs', async () => {
  clock = install({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); const leave = testMocks.fn(); const remount = testMocks.fn();
  recoverRejectedCollaboration({ isHost: true, projectId: 'p', scriptId: 's', doc, preserve: testMocks.fn(), disconnect: testMocks.fn(), isCurrent: () => false, leave, clearGuestProject: testMocks.fn(), markUnsaved: testMocks.fn(), remount });
  await clock.runAllAsync();
  expect(leave).not.toHaveBeenCalled(); expect(remount).not.toHaveBeenCalled();
});
