import { ModuleMocker } from 'jest-mock';
import { install } from '@sinonjs/fake-timers';
import { describe, it } from 'node:test';
import { expect } from 'expect';
import { reviewServerSupportsFormatting, reviewAuthToken, hasPendingFormat, reviewCapability, REVIEW_PROTOCOL } from './reviewProtocol.js';

const testMocks = new ModuleMocker(globalThis);
const response = (data, status = 200) => new Response(JSON.stringify(data), { status });

describe('review client compatibility', () => {
  it('preserves invite credentials when adding the review version', () => {
    for (const token of ['my-invite', 'jwt:access|invite:my-invite']) {
      const wire = reviewAuthToken(token);
      expect(wire.split('|')).toContain(`review:${REVIEW_PROTOCOL}`);
      expect(wire.split('|').find((p) => p.startsWith('invite:'))).toBe('invite:my-invite');
    }
  });
  it('recognizes pending format reviews before seeding legacy servers', () => {
    expect(hasPendingFormat({ type: 'doc', content: [{ type: 'text', text: 'Words', marks: [{ type: 'suggestionFormat', attrs: {} }] }] })).toBe(true);
    expect(hasPendingFormat({ type: 'doc', content: [{ type: 'text', text: 'Words', marks: [{ type: 'bold' }] }] })).toBe(false);
  });
  it('enables formatting only when the initial capability check succeeds', async () => {
    const fetcher = testMocks.fn(async () => response({ service: 'opendraft-collab', reviewProtocol: REVIEW_PROTOCOL }));
    expect(await reviewServerSupportsFormatting('wss://example.test/collab/', fetcher)).toBe(true);
    expect(fetcher).toHaveBeenCalledWith('https://example.test/collab/health', { cache: 'no-store' });
    for (const unavailable of [
      async () => response({ service: 'opendraft-collab' }),
      async () => response({ service: 'opendraft-collab', reviewProtocol: 999 }),
      async () => response({}, 429),
      async () => new Response('not JSON'),
      async () => { throw new Error('Offline'); },
    ]) expect(await reviewServerSupportsFormatting('ws://example.test', unavailable)).toBe(false);
  });
  it('degrades a timed-out health check to text collaboration', async () => {
    const clock = install({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const probe = reviewServerSupportsFormatting('ws://example.test', () => new Promise(() => {}));
      await clock.tickAsync(10000);
      expect(await probe).toBe(false);
    } finally { clock.uninstall(); }
  });
});

it('recovers formatting capability from server messages after a failed probe', async () => {
  let allowed = await reviewServerSupportsFormatting('ws://example.test', async () => response({}, 429));
  expect(allowed).toBe(false);
  for (const enabled of [true, false, true]) {
    const advertised = reviewCapability(JSON.stringify({ type: 'review-capability', enabled }));
    if (advertised !== null) allowed = advertised;
    expect(allowed).toBe(enabled);
  }
  for (const payload of ['not JSON', 'null', '{"type":"other","enabled":true}', '{"type":"review-capability","enabled":"true"}']) expect(reviewCapability(payload)).toBeNull();
});
