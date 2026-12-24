// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// What the live connection decides: topics per call, the event-stream parser, backoff and the debounced hub; run with: pnpm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEBOUNCE_MS, POLL_AFTER, backoff, createHub, parseEvents, topicsFor } from './liveCore.ts';

function fakeTimers() {
  const queue = [];
  return {
    set: (fn, ms) => { queue.push({ fn, ms }); return queue.length; },
    clear: (h) => { queue[h - 1] = null; },
    run: () => { const due = queue.splice(0).filter(Boolean); due.forEach((t) => t.fn()); return due; },
  };
}

test('each call refetches only on the topics behind its data', () => {
  assert.deepEqual(topicsFor('/admin/status'), ['spaces', 'documents', 'sync']);
  assert.deepEqual(topicsFor('/admin/console/orgs/acme/members'), ['members', 'invites']);
  assert.ok(topicsFor('/admin/console/orgs').includes('plan'));
  assert.deepEqual(topicsFor('/admin/console/groups/eng'), ['groups']);
  assert.deepEqual(topicsFor('/console/invitations'), ['invites']);
  assert.deepEqual(topicsFor('/admin/console/modules'), ['jobs', 'modules']);
  assert.ok(topicsFor('/admin/audit?limit=500').includes('usage'));
  assert.deepEqual(topicsFor('/admin/console/dependencies'), []);
  assert.ok(!topicsFor('/intelligence/usage').includes('usage'));  // its own fetch counts as usage: never a loop
});

test('the parser keeps an unfinished event for the next chunk and skips comments', () => {
  const first = parseEvents('retry: 3000\n: connected\n\nid: 7\nevent: change\ndata: {"topic":"spaces"}\n\nid: 8\nevent: ch');
  assert.deepEqual(first.events, [{ retry: 3000 }, { id: '7', event: 'change', data: '{"topic":"spaces"}' }]);
  const second = parseEvents(`${first.rest}ange\ndata: {"topic":"orgs"}\n\n: heartbeat\n\n`);
  assert.deepEqual(second.events, [{ id: '8', event: 'change', data: '{"topic":"orgs"}' }]);
  assert.equal(second.rest, '');
  assert.deepEqual(parseEvents('id: 1\r\ndata: x\r\n\r\n').events, [{ id: '1', data: 'x' }]);
});

test('reconnecting waits longer each time, from the server hint up to 30 seconds', () => {
  assert.equal(backoff(0, 3000, 0.5), 3000);
  assert.equal(backoff(1, 3000, 0.5), 6000);
  assert.equal(backoff(10, 3000, 0.5), 30000);
  assert.ok(backoff(0, 3000, 0) < backoff(0, 3000, 1));
  assert.equal(POLL_AFTER, 2);
});

test('changes within the debounce reach each subscriber once, and only for its topics', () => {
  const timers = fakeTimers();
  const hub = createHub(timers);
  const calls = { spaces: 0, orgs: 0 };
  hub.subscribe(['spaces', 'documents'], () => { calls.spaces += 1; });
  const off = hub.subscribe(['orgs'], () => { calls.orgs += 1; });
  hub.emit('spaces');
  hub.emit('documents');
  hub.emit('jobs');
  const ran = timers.run();
  assert.equal(ran.length, 1);
  assert.equal(ran[0].ms, DEBOUNCE_MS);
  assert.deepEqual(calls, { spaces: 1, orgs: 0 });
  hub.emit('*');
  timers.run();
  assert.deepEqual(calls, { spaces: 2, orgs: 1 });
  off();
  hub.emit('orgs');
  assert.equal(timers.run().length, 0);
});

test('one refetch subscribed twice runs once, and survives one of them leaving', () => {
  const timers = fakeTimers();
  const hub = createHub(timers);
  let runs = 0;
  const refetch = () => { runs += 1; };
  const first = hub.subscribe(['spaces'], refetch);
  hub.subscribe(['spaces', 'sync'], refetch);
  hub.emit('spaces');
  timers.run();
  assert.equal(runs, 1);
  first();
  hub.emit('sync');
  timers.run();
  assert.equal(runs, 2);
});
