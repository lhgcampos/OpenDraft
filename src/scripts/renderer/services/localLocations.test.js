import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocationApi } from './localLocations.js';

test('locations from two editor windows survive competing saves', async () => {
  let stored = null;
  let attempts = 0;
  const store = {
    async read() { return structuredClone(stored); },
    async write(_projectId, locations, before) {
      attempts += 1;
      if (JSON.stringify(stored) !== JSON.stringify(before)) return false;
      stored = structuredClone(locations);
      return true;
    },
  };
  const firstWindow = createLocationApi(store);
  const secondWindow = createLocationApi(store);
  const [first, second] = await Promise.all([
    firstWindow.createLocation('project', { name: 'Kitchen' }),
    secondWindow.createLocation('project', { name: 'Barn' }),
  ]);
  assert.equal(attempts, 3, 'the second write had to retry with the first location');
  const result = await firstWindow.listLocations('project');
  assert.deepEqual(result.map(({ id, name }) => ({ id, name })), [
    { id: first.id, name: 'KITCHEN' }, { id: second.id, name: 'BARN' },
  ]);
});
