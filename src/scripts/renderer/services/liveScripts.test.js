import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { cloudApi } from './cloudApi.js';
import { ApiError } from './api.js';
import {
  errorText, forgetLiveMoves, isMovingToLive, isScriptLiveError,
  moveToLiveSession, openLiveScript, opensLive,
} from './liveScripts.js';

beforeEach(() => forgetLiveMoves());
const content = { type: 'doc', content: [] };

test('opens shared projects and scripts marked live through their live sessions', () => {
  assert.equal(opensLive('~key', { live: false }), true);
  assert.equal(opensLive('~key', null), true);
  assert.equal(opensLive('film', { live: true }), true);
  assert.equal(opensLive('film', { live: false }), false);
  assert.equal(opensLive(null, undefined), false);
});

test('opens the joined session with its full encoded token', async t => {
  const join = t.mock.method(cloudApi, 'joinLiveScript', async () => ({ collab_token: 'abc/def' }));
  const navigate = t.mock.fn();
  assert.equal(await openLiveScript('~key', 'script', navigate, { replace: true }), true);
  assert.deepEqual(join.mock.calls[0].arguments, ['~key', 'script']);
  assert.deepEqual(navigate.mock.calls[0].arguments, ['/collab/abc%2Fdef', { replace: true }]);
});

test('reports server-provided context for a script that went live', () => {
  const live = new ApiError(409, { detail: { error: 'script_is_live', message: 'Reopen it.' } }, 'HTTP 409');
  assert.equal(isScriptLiveError(live), true);
  assert.equal(errorText(live), 'Reopen it.');
  assert.equal(isScriptLiveError(new ApiError(409, { detail: 'Conflicting save' }, 'HTTP 409')), false);
  assert.equal(isScriptLiveError(new Error('plain')), false);
  assert.equal(errorText(new ApiError(403, { detail: 'Not yours' }, 'forbidden')), 'Not yours');
});

test('keeps refused edits beside the live script before joining', async t => {
  const create = t.mock.method(cloudApi, 'createScript', async () => ({ meta: { id: 'copy' } }));
  t.mock.method(cloudApi, 'joinLiveScript', async () => ({ collab_token: 't' }));
  const navigate = t.mock.fn();
  assert.equal(await moveToLiveSession('film', 'script', 'Pilot', content, navigate), true);
  assert.deepEqual(create.mock.calls[0].arguments, [
    'film', { title: 'Pilot (device copy)', content, format: 'json' },
  ]);
  assert.deepEqual(navigate.mock.calls[0].arguments, ['/collab/t', { replace: true }]);
  assert.equal(isMovingToLive('film', 'script'), false);
});

test('stays in the editor when a copy fails and retries after the cooldown', async t => {
  t.mock.timers.enable({ apis: ['Date'] });
  t.mock.method(console, 'error', () => {});
  const create = t.mock.method(cloudApi, 'createScript', async () => ({ meta: { id: 'copy' } }));
  create.mock.mockImplementationOnce(async () => { throw new Error('quota'); });
  const join = t.mock.method(cloudApi, 'joinLiveScript', async () => ({ collab_token: 't' }));
  const navigate = t.mock.fn();
  const move = () => moveToLiveSession('film', 'script', 'Pilot', content, navigate);

  assert.equal(await move(), false);
  assert.equal(isMovingToLive('film', 'script'), false);
  assert.equal(await move(), false);
  assert.equal(create.mock.callCount(), 1);
  assert.equal(join.mock.callCount(), 0);
  assert.equal(navigate.mock.callCount(), 0);

  t.mock.timers.tick(61_000);
  assert.equal(await move(), true);
  assert.equal(create.mock.callCount(), 2);
  assert.equal(join.mock.callCount(), 1);
});

test('keeps a single copy if joining fails and resumes ordinary saves after reopen', async t => {
  t.mock.method(console, 'error', () => {});
  const create = t.mock.method(cloudApi, 'createScript', async () => ({ meta: { id: 'copy' } }));
  t.mock.method(cloudApi, 'joinLiveScript', async () => { throw new Error('offline'); });
  const navigate = t.mock.fn();
  const move = () => moveToLiveSession('film', 'script', 'Pilot', content, navigate);
  assert.equal(await move(), false);
  assert.equal(await move(), false);
  assert.equal(create.mock.callCount(), 1);
  assert.equal(navigate.mock.callCount(), 0);
  assert.equal(isMovingToLive('film', 'script'), true);
  forgetLiveMoves();
  assert.equal(isMovingToLive('film', 'script'), false);
});
