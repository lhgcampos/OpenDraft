import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { pullDeviceContent } from './deviceSyncStore.js';

const pull = mock.fn(async () => true);
const binding = { project_id: 'project', scope: 'scope', binding_id: 'binding', generation: 'g1',
  enabled: 1, published: 1, last_synced: 0 };
const meta = format => ({ id: 'script', title: 'Pilot', format });
const body = (type, text) => ({ type: 'doc', content: [{ type, content: [{ type: 'text', text }] }] });
const screenplay = body('action', 'Rain.');
const treatment = body('paragraph', 'It rains.');
const original = content => ({ raw: JSON.stringify(content), updated_at: '', content });
const empty = { type: 'doc', content: [{ type: 'sceneHeading', content: [] }] };

beforeEach(() => {
  window.openDraft = { libraryPing: async () => {}, librarySyncPullDeviceContent: pull };
  pull.mock.resetCalls();
});

test('rejects a body in a different format and protects an existing document against empty data', async () => {
  assert.equal(await pullDeviceContent(binding, meta('screenplay'), treatment, original(screenplay)), false);
  assert.equal(await pullDeviceContent(binding, meta('treatment'), screenplay, original(treatment)), false);
  assert.equal(await pullDeviceContent(binding, meta('screenplay'), empty, original(screenplay)), false);
  assert.equal(pull.mock.callCount(), 0);
});

test('sends a matching body if the editor is still opening the same script', async () => {
  assert.equal(await pullDeviceContent(binding, meta('treatment'), treatment, original(treatment)), true);
  assert.equal(await pullDeviceContent(binding, meta('screenplay'), screenplay, original(screenplay)), true);
  assert.equal(await pullDeviceContent(binding, meta('treatment'), empty, original({ type: 'doc', content: [] })), true);
  assert.equal(await pullDeviceContent(binding, meta('screenplay'), screenplay, original(screenplay), () => false), false);
  assert.equal(pull.mock.callCount(), 3);
  const [request] = pull.mock.calls[0].arguments;
  assert.deepEqual(request, { binding, meta: meta('treatment'), body: treatment, original: original(treatment) });
});
