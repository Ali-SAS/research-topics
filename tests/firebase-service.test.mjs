import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createStorageService,
  DEMO_DATA_KEY,
  DEMO_ADMIN_KEY,
} from '../js/firebase-service.js';

const NOW = '2026-12-31T18:00:00.000Z';
const SAMPLE_ID = 'r_2026_w01';
const DATA_KEY = 'test_platform_data';
const ADMIN_KEY = 'test_platform_admin';

const ADAPTER_METHODS = [
  'onAuthChange',
  'signInAdmin',
  'signOutAdmin',
  'subscribeActiveRoundId',
  'subscribeRoundsMeta',
  'subscribeRoundBookings',
  'createRound',
  'setActiveRound',
  'updateRoundMeta',
  'deleteRound',
  'bookTopic',
  'updateBooking',
  'cancelBooking',
  'resetRoundBookings',
  'ready',
  'dispose',
];

function createFakeStorage() {
  const map = new Map();
  const control = { failWrites: false };

  const storage = {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (control.failWrites) throw new Error('Simulated storage quota error');
      map.set(key, String(value));
    },
    removeItem(key) {
      if (control.failWrites) throw new Error('Simulated storage quota error');
      map.delete(key);
    },
  };

  return { storage, control };
}

function createFakeEventTarget() {
  const listeners = new Map();

  return {
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) {
      const set = listeners.get(type);
      if (set) set.delete(listener);
    },
    dispatch(type, event) {
      for (const listener of [...(listeners.get(type) || [])]) listener(event);
    },
    listenerCount(type) {
      return listeners.get(type) ? listeners.get(type).size : 0;
    },
  };
}

function createHarness(overrides = {}) {
  const fake = createFakeStorage();
  const target = createFakeEventTarget();
  const storage = overrides.storage ?? fake.storage;
  const eventTarget = overrides.eventTarget !== undefined ? overrides.eventTarget : target;

  const service = createStorageService(
    {},
    {
      storage,
      eventTarget,
      now: () => NOW,
      dataKey: DATA_KEY,
      adminKey: ADMIN_KEY,
      ...overrides,
    },
  );

  return { service, storage, control: fake.control, target };
}

function readData(storage) {
  const raw = storage.getItem(DATA_KEY);
  return raw === null ? null : JSON.parse(raw);
}

function roundInput(overrides = {}) {
  return {
    id: 'r_2026_w02',
    title: 'بحوث الفصل الثاني',
    course: 'قواعد البيانات',
    teamSize: 2,
    allowNote: true,
    noteRequired: false,
    topics: ['موضوع ألف', 'موضوع باء', 'موضوع جيم'],
    ...overrides,
  };
}

function samplePayload(overrides = {}) {
  return {
    students: ['طالب أول كامل', 'طالب ثاني كامل', 'طالب ثالث كامل'],
    note: 'شعبة ب',
    bookedAt: '2026-12-31T19:00:00.000Z',
    ...overrides,
  };
}

function bookingPayload2(overrides = {}) {
  return {
    students: ['طالب أول كامل', 'طالب ثاني كامل'],
    note: 'شعبة ب',
    bookedAt: '2026-12-31T20:00:00.000Z',
    ...overrides,
  };
}

async function signIn(service) {
  const result = await service.signInAdmin('admin@example.com', 'test-password');
  assert.deepEqual(result, {
    ok: true,
    user: { uid: 'demo-admin', email: 'admin@example.com', isDemo: true },
  });
  return result;
}

// ---------------------------------------------------------------------------
// Factory, seeding and default keys
// ---------------------------------------------------------------------------

test('factory selects demo mode unless both apiKey and databaseURL are configured', () => {
  const demoConfigs = [
    undefined,
    null,
    {},
    { apiKey: '' },
    { apiKey: 'only-key' },
    { databaseURL: 'https://example.firebaseio.com' },
    { apiKey: '   ', databaseURL: 'https://example.firebaseio.com' },
    { apiKey: 'only-key', databaseURL: '   ' },
  ];

  for (const config of demoConfigs) {
    const fake = createFakeStorage();
    const adapter = createStorageService(config, {
      storage: fake.storage,
      eventTarget: null,
      now: () => NOW,
      dataKey: DATA_KEY,
      adminKey: ADMIN_KEY,
    });

    assert.equal(adapter.mode, 'demo', `config ${JSON.stringify(config)} should use demo mode`);
    for (const method of ADAPTER_METHODS) {
      assert.equal(typeof adapter[method], 'function', `demo adapter is missing ${method}()`);
    }
    adapter.dispose();
  }

  const live = createStorageService({
    apiKey: 'public-api-key',
    databaseURL: 'https://example.firebaseio.com',
  });

  assert.equal(live.mode, 'firebase');
  for (const method of ADAPTER_METHODS) {
    assert.equal(typeof live[method], 'function', `firebase adapter is missing ${method}()`);
  }
  live.dispose();
});

test('first boot seeds one realistic Arabic round with 3-member teams, 5 topics and 1 booking', () => {
  const { service, storage } = createHarness();
  const data = readData(storage);

  assert.equal(data.activeRoundId, SAMPLE_ID);
  assert.deepEqual(Object.keys(data.roundsMeta), [SAMPLE_ID]);

  const round = data.roundsMeta[SAMPLE_ID];
  assert.equal(round.id, SAMPLE_ID);
  assert.equal(round.title, 'بحوث الفصل الأول');
  assert.equal(round.course, 'هندسة البرمجيات');
  assert.equal(round.teamSize, 3);
  assert.equal(round.allowNote, true);
  assert.equal(round.noteRequired, false);
  assert.equal(round.locked, false);
  assert.equal(round.archived, false);
  assert.equal(round.createdAt, NOW);
  assert.equal(round.topics.length, 5);
  assert.ok(round.topics.every((topic) => typeof topic === 'string' && topic.length > 10));
  assert.match(round.topics[2], /AutoCAD/);
  assert.match(round.topics[2], /Civil 3D/);

  const bookings = data.roundBookings[SAMPLE_ID];
  assert.deepEqual(Object.keys(bookings), ['topic_1']);
  assert.equal(bookings.topic_1.students.length, 3);
  assert.equal(bookings.topic_1.note, 'شعبة أ');
  assert.equal(bookings.topic_1.bookedAt, '2026-12-31T18:05:00.000Z');

  const metas = [];
  const active = [];
  const roundBookings = [];
  service.subscribeRoundsMeta((value) => metas.push(value));
  service.subscribeActiveRoundId((value) => active.push(value));
  service.subscribeRoundBookings(SAMPLE_ID, (value) => roundBookings.push(value));

  assert.deepEqual(active, [SAMPLE_ID]);
  assert.equal(Object.keys(metas[0]).length, 1);
  assert.deepEqual(metas[0][SAMPLE_ID].topics, round.topics);
  assert.deepEqual(Object.keys(roundBookings[0]), ['topic_1']);
  assert.deepEqual(roundBookings[0].topic_1.students, bookings.topic_1.students);

  // A second adapter sharing the same storage must not overwrite existing data.
  const second = createStorageService(
    {},
    { storage, eventTarget: null, now: () => '2030-01-01T00:00:00.000Z', dataKey: DATA_KEY, adminKey: ADMIN_KEY },
  );
  const secondData = readData(storage);
  assert.equal(secondData.roundsMeta[SAMPLE_ID].createdAt, NOW);
  assert.equal(secondData.roundBookings[SAMPLE_ID].topic_1.bookedAt, '2026-12-31T18:05:00.000Z');

  service.dispose();
  second.dispose();
});

test('uses the exported default demo keys when no key overrides are provided', async () => {
  const fake = createFakeStorage();
  const service = createStorageService({}, { storage: fake.storage, eventTarget: null, now: () => NOW });

  assert.equal(typeof DEMO_DATA_KEY, 'string');
  assert.equal(typeof DEMO_ADMIN_KEY, 'string');
  assert.ok(fake.storage.getItem(DEMO_DATA_KEY));
  assert.equal(fake.storage.getItem(DEMO_ADMIN_KEY), null);

  await signIn(service);
  assert.ok(fake.storage.getItem(DEMO_ADMIN_KEY));
});

test('corrupt storage is reseeded, while a valid empty state is preserved', () => {
  const corrupt = createFakeStorage();
  corrupt.storage.setItem(DATA_KEY, '{not valid json');
  const repairedService = createStorageService(
    {},
    { storage: corrupt.storage, eventTarget: null, now: () => NOW, dataKey: DATA_KEY, adminKey: ADMIN_KEY },
  );
  const repaired = readData(corrupt.storage);
  assert.equal(Object.keys(repaired.roundsMeta).length, 1);
  assert.equal(repaired.activeRoundId, SAMPLE_ID);
  assert.equal(Object.keys(repaired.roundBookings[SAMPLE_ID]).length, 1);

  const empty = createFakeStorage();
  const emptyState = { activeRoundId: null, roundsMeta: {}, roundBookings: {} };
  empty.storage.setItem(DATA_KEY, JSON.stringify(emptyState));

  const emptyService = createStorageService(
    {},
    { storage: empty.storage, eventTarget: null, now: () => NOW, dataKey: DATA_KEY, adminKey: ADMIN_KEY },
  );
  const metas = [];
  const active = [];
  emptyService.subscribeRoundsMeta((value) => metas.push(value));
  emptyService.subscribeActiveRoundId((value) => active.push(value));

  assert.deepEqual(metas, [{}]);
  assert.deepEqual(active, [null]);
  assert.deepEqual(JSON.parse(empty.storage.getItem(DATA_KEY)), emptyState);

  repairedService.dispose();
  emptyService.dispose();
});

// ---------------------------------------------------------------------------
// Subscriptions and authentication
// ---------------------------------------------------------------------------

test('subscriptions emit immediately, update on changes, and unsubscribe cleanly', async () => {
  const { service } = createHarness();
  const ids = [];
  const metas = [];
  const bookings = [];

  const unsubId = service.subscribeActiveRoundId((value) => ids.push(value));
  const unsubMeta = service.subscribeRoundsMeta((value) => metas.push(value));
  const unsubBookings = service.subscribeRoundBookings(SAMPLE_ID, (value) => bookings.push(value));

  assert.deepEqual(ids, [SAMPLE_ID]);
  assert.equal(metas.length, 1);
  assert.deepEqual(Object.keys(metas[0]), [SAMPLE_ID]);
  assert.equal(bookings.length, 1);
  assert.deepEqual(Object.keys(bookings[0]), ['topic_1']);

  await signIn(service);
  const created = await service.createRound(roundInput({ id: 'r_2' }), true);
  assert.equal(created.ok, true);

  assert.deepEqual(ids, [SAMPLE_ID, 'r_2']);
  assert.equal(metas.length, 2);
  assert.equal(metas[1].r_2.title, 'بحوث الفصل الثاني');
  assert.equal(bookings.length, 1, 'metadata/active changes must not re-emit round bookings');

  // Unsubscribe is idempotent and stops all further deliveries.
  unsubId();
  unsubId();
  unsubMeta();
  unsubBookings();

  assert.deepEqual(await service.setActiveRound(SAMPLE_ID), { ok: true });
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_2', samplePayload()), { ok: true });

  assert.deepEqual(ids, [SAMPLE_ID, 'r_2']);
  assert.equal(metas.length, 2);
  assert.equal(bookings.length, 1);
});

test('two subscribers to the same stream unsubscribe independently', async () => {
  const { service } = createHarness();
  const first = [];
  const second = [];

  const firstCallback = (value) => first.push(value);
  const unsubFirst = service.subscribeActiveRoundId(firstCallback);
  const unsubSecond = service.subscribeActiveRoundId(firstCallback);
  service.subscribeActiveRoundId((value) => second.push(value));

  await signIn(service);
  await service.createRound(roundInput({ id: 'r_2' }), true);
  assert.equal(first.length, 4);
  assert.equal(second.length, 2);

  unsubFirst();
  await service.setActiveRound(SAMPLE_ID);
  assert.equal(first.length, 5, 'one registration remains active for the shared callback');
  assert.equal(second.length, 3);

  unsubSecond();
  await service.setActiveRound('r_2');
  assert.equal(first.length, 5);
  assert.equal(second.length, 4);
});

test('demo auth accepts any valid email and non-empty password, persists the session and signs out', async () => {
  const { service, storage, target } = createHarness();
  const seen = [];
  const unsub = service.onAuthChange((user) => seen.push(user));

  assert.deepEqual(seen, [null]);

  assert.deepEqual(await service.signInAdmin('not-an-email', 'some-password'), { ok: false, reason: 'INVALID_EMAIL' });
  assert.deepEqual(await service.signInAdmin('admin@example.com', ''), { ok: false, reason: 'MISSING_PASSWORD' });
  assert.deepEqual(await service.signInAdmin('admin@example.com', '   '), { ok: false, reason: 'MISSING_PASSWORD' });
  assert.equal(seen.length, 1, 'failed sign-ins must not notify auth subscribers');

  const login = await service.signInAdmin('  Admin@Example.com ', 'any-non-empty-password');
  assert.deepEqual(login, { ok: true, user: { uid: 'demo-admin', email: 'Admin@Example.com', isDemo: true } });
  assert.deepEqual(seen, [null, login.user]);

  // The demo session survives creating a new adapter on the same storage.
  const second = createStorageService(
    {},
    { storage, eventTarget: null, now: () => NOW, dataKey: DATA_KEY, adminKey: ADMIN_KEY },
  );
  const secondSeen = [];
  second.onAuthChange((user) => secondSeen.push(user));
  assert.deepEqual(secondSeen, [login.user]);

  const adminBefore = storage.getItem(ADMIN_KEY);
  assert.deepEqual(await second.signOutAdmin(), { ok: true });
  const adminAfter = storage.getItem(ADMIN_KEY);
  assert.equal(adminAfter, null);
  assert.deepEqual(secondSeen, [login.user, null]);

  // Another tab receives the logout through the storage event.
  target.dispatch('storage', { key: ADMIN_KEY, oldValue: adminBefore, newValue: adminAfter });
  assert.deepEqual(seen, [null, login.user, null]);

  unsub();
  await service.signInAdmin('other@example.com', 'another-password');
  assert.equal(seen.length, 3, 'callbacks must not fire after unsubscribe');

  second.dispose();
});

test('admin-only mutations are denied without a demo admin session', async () => {
  const { service, storage } = createHarness();
  const before = storage.getItem(DATA_KEY);

  assert.deepEqual(await service.createRound(roundInput(), true), { ok: false, reason: 'PERMISSION_DENIED' });
  assert.deepEqual(await service.setActiveRound(SAMPLE_ID), { ok: false, reason: 'PERMISSION_DENIED' });
  assert.deepEqual(await service.updateRoundMeta(SAMPLE_ID, { locked: true }), { ok: false, reason: 'PERMISSION_DENIED' });
  assert.deepEqual(await service.updateBooking(SAMPLE_ID, 'topic_1', samplePayload()), {
    ok: false,
    reason: 'PERMISSION_DENIED',
  });
  assert.deepEqual(await service.cancelBooking(SAMPLE_ID, 'topic_1'), { ok: false, reason: 'PERMISSION_DENIED' });
  assert.deepEqual(await service.resetRoundBookings(SAMPLE_ID), { ok: false, reason: 'PERMISSION_DENIED' });

  assert.equal(storage.getItem(DATA_KEY), before);

  await signIn(service);
  assert.deepEqual(await service.setActiveRound(SAMPLE_ID), { ok: true });

  await service.signOutAdmin();
  assert.deepEqual(await service.setActiveRound(SAMPLE_ID), { ok: false, reason: 'PERMISSION_DENIED' });
});

// ---------------------------------------------------------------------------
// Round management
// ---------------------------------------------------------------------------

test('createRound normalizes input, rejects invalid data and duplicate ids, and optionally sets the active round', async () => {
  const { service, storage } = createHarness();
  await signIn(service);

  const metas = [];
  service.subscribeRoundsMeta((value) => metas.push(value));

  const created = await service.createRound(
    roundInput({
      title: '  بحوث   الفصل الثاني ',
      course: '  قواعد   البيانات ',
      teamSize: 2,
      allowNote: true,
      noteRequired: true,
      topics: ['  موضوع ألف  ', '', '   ', 'موضوع باء'],
      locked: true,
      archived: true,
      createdAt: '1999-01-01T00:00:00.000Z',
    }),
    false,
  );

  const expectedRound = {
    id: 'r_2026_w02',
    title: 'بحوث الفصل الثاني',
    course: 'قواعد البيانات',
    teamSize: 2,
    allowNote: true,
    noteRequired: true,
    locked: false,
    archived: false,
    createdAt: NOW,
    topics: ['موضوع ألف', 'موضوع باء'],
  };

  assert.deepEqual(created, { ok: true, roundId: 'r_2026_w02', round: expectedRound });
  assert.deepEqual(readData(storage).roundsMeta.r_2026_w02, expectedRound);
  assert.equal(readData(storage).activeRoundId, SAMPLE_ID, 'activeRoundId changes only when setAsActive is true');
  assert.equal(metas.length, 2);
  assert.deepEqual(metas[1].r_2026_w02, expectedRound);

  // Duplicate explicit id must not overwrite the existing round.
  assert.deepEqual(await service.createRound(roundInput({ title: 'عنوان مختلف' }), true), {
    ok: false,
    reason: 'ROUND_EXISTS',
  });
  assert.equal(readData(storage).roundsMeta.r_2026_w02.title, 'بحوث الفصل الثاني');
  assert.equal(readData(storage).activeRoundId, SAMPLE_ID);

  // Missing id is generated and setAsActive updates activeRoundId + notifies.
  const activeCalls = [];
  service.subscribeActiveRoundId((value) => activeCalls.push(value));

  const generated = await service.createRound(
    roundInput({
      id: undefined,
      title: 'جولة جديدة',
      course: 'مادة جديدة',
      teamSize: 1,
      allowNote: false,
      noteRequired: false,
      topics: ['موضوع وحيد'],
    }),
    true,
  );

  assert.equal(generated.ok, true);
  assert.match(generated.roundId, /^r_[a-z0-9]+_[a-z0-9]+$/);
  assert.equal(generated.round.id, generated.roundId);
  assert.equal(generated.round.allowNote, false);
  assert.equal(generated.round.noteRequired, false);
  assert.deepEqual(generated.round.topics, ['موضوع وحيد']);
  assert.deepEqual(activeCalls, [SAMPLE_ID, generated.roundId]);
  assert.equal(readData(storage).activeRoundId, generated.roundId);
  assert.ok(readData(storage).roundsMeta[generated.roundId]);

  const beforeInvalid = storage.getItem(DATA_KEY);
  const invalidInputs = [
    null,
    'not-an-object',
    roundInput({ teamSize: 0 }),
    roundInput({ teamSize: 7 }),
    roundInput({ teamSize: 1.5 }),
    roundInput({ teamSize: '2' }),
    roundInput({ title: '   ' }),
    roundInput({ course: '' }),
    roundInput({ topics: 'not-a-list' }),
    roundInput({ topics: 123 }),
    roundInput({ id: 'bad/id' }),
    roundInput({ id: 'bad.id' }),
    roundInput({ id: '__proto__' }),
  ];

  for (const input of invalidInputs) {
    assert.deepEqual(await service.createRound(input, false), { ok: false, reason: 'INVALID_ROUND' });
  }
  assert.equal(storage.getItem(DATA_KEY), beforeInvalid, 'invalid createRound calls must not change storage');
});

test('setActiveRound and updateRoundMeta manage locks, archives and metadata patches', async () => {
  const { service, storage } = createHarness();
  await signIn(service);

  assert.equal((await service.createRound(roundInput({ id: 'r_2' }), false)).ok, true);

  const activeCalls = [];
  const metaCalls = [];
  service.subscribeActiveRoundId((value) => activeCalls.push(value));
  service.subscribeRoundsMeta((value) => metaCalls.push(value));

  assert.deepEqual(await service.setActiveRound('r_2'), { ok: true });
  assert.equal(activeCalls.at(-1), 'r_2');
  assert.equal(readData(storage).activeRoundId, 'r_2');
  assert.deepEqual(await service.setActiveRound('missing'), { ok: false, reason: 'ROUND_NOT_FOUND' });
  assert.deepEqual(await service.setActiveRound('bad/id'), { ok: false, reason: 'ROUND_NOT_FOUND' });

  const metaCountBeforeLock = metaCalls.length;
  assert.deepEqual(await service.updateRoundMeta('r_2', { locked: true }), { ok: true });
  assert.equal(readData(storage).roundsMeta.r_2.locked, true);
  assert.equal(metaCalls.length, metaCountBeforeLock + 1);
  assert.equal(metaCalls.at(-1).r_2.locked, true);

  const fullPatch = {
    title: '  عنوان محدث ',
    course: 'مادة محدثة',
    teamSize: 3,
    allowNote: false,
    noteRequired: true,
    locked: false,
    archived: true,
    topics: ['جديد 1', 'جديد 2', 'جديد 3'],
    id: 'hacked',
    createdAt: '1999-01-01T00:00:00.000Z',
    extra: 'ignored',
  };

  assert.deepEqual(await service.updateRoundMeta('r_2', fullPatch), { ok: true });
  const updated = readData(storage).roundsMeta.r_2;
  assert.equal(updated.id, 'r_2');
  assert.equal(updated.createdAt, NOW);
  assert.equal(updated.title, 'عنوان محدث');
  assert.equal(updated.course, 'مادة محدثة');
  assert.equal(updated.teamSize, 3);
  assert.equal(updated.allowNote, false);
  assert.equal(updated.noteRequired, true);
  assert.equal(updated.locked, false);
  assert.equal(updated.archived, true);
  assert.deepEqual(updated.topics, ['جديد 1', 'جديد 2', 'جديد 3']);
  assert.equal(updated.extra, undefined);

  // Archived rounds cannot be made active.
  assert.deepEqual(await service.setActiveRound(SAMPLE_ID), { ok: true });
  assert.deepEqual(await service.setActiveRound('r_2'), { ok: false, reason: 'ROUND_ARCHIVED' });
  assert.equal(readData(storage).activeRoundId, SAMPLE_ID);

  assert.deepEqual(await service.updateRoundMeta('r_2', { archived: false }), { ok: true });
  assert.deepEqual(await service.setActiveRound('r_2'), { ok: true });
  assert.equal(readData(storage).activeRoundId, 'r_2');

  assert.deepEqual(await service.updateRoundMeta('missing', { locked: true }), {
    ok: false,
    reason: 'ROUND_NOT_FOUND',
  });

  const metaCountBeforeInvalid = metaCalls.length;
  const invalidPatches = [
    null,
    'bad',
    { teamSize: 0 },
    { teamSize: 7 },
    { teamSize: '3' },
    { title: '   ' },
    { course: '' },
    { locked: 'yes' },
    { allowNote: 1 },
    { noteRequired: null },
    { archived: 'true' },
    { topics: 'nope' },
    { topics: 123 },
  ];

  for (const patch of invalidPatches) {
    assert.deepEqual(await service.updateRoundMeta('r_2', patch), { ok: false, reason: 'INVALID_ROUND' });
  }
  assert.equal(metaCalls.length, metaCountBeforeInvalid, 'invalid patches must not notify or write');

  // Empty patches (or patches with only ignored keys) are successful no-ops.
  assert.deepEqual(await service.updateRoundMeta('r_2', {}), { ok: true });
  assert.deepEqual(await service.updateRoundMeta('r_2', { unknownField: 123 }), { ok: true });
  assert.equal(metaCalls.length, metaCountBeforeInvalid);
});

// ---------------------------------------------------------------------------
// Booking workflow and atomicity
// ---------------------------------------------------------------------------

test('bookTopic bookings only empty slots, is atomic under race, and validates payloads and round state', async () => {
  const { service, storage } = createHarness();
  const bookingCalls = [];
  service.subscribeRoundBookings(SAMPLE_ID, (value) => bookingCalls.push(value));

  const payload = samplePayload({
    students: ['  طالب   أول كامل ', 'طالب ثاني كامل', 'طالب ثالث كامل'],
    note: '  شعبة   ب ',
    bookedAt: ' 2026-12-31T19:00:00.000Z ',
  });

  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_2', payload), { ok: true });

  const stored = readData(storage).roundBookings[SAMPLE_ID].topic_2;
  assert.deepEqual(stored, {
    students: ['طالب أول كامل', 'طالب ثاني كامل', 'طالب ثالث كامل'],
    note: 'شعبة ب',
    bookedAt: '2026-12-31T19:00:00.000Z',
  });
  assert.ok(bookingCalls.at(-1).topic_2);
  assert.ok(bookingCalls.at(-1).topic_1);

  // Occupied slot cannot be overwritten.
  assert.deepEqual(
    await service.bookTopic(
      SAMPLE_ID,
      'topic_2',
      samplePayload({ students: ['اسم مختلف أول', 'اسم مختلف ثاني', 'اسم مختلف ثالث'] }),
    ),
    { ok: false, reason: 'SLOT_TAKEN' },
  );
  assert.deepEqual(readData(storage).roundBookings[SAMPLE_ID].topic_2, stored);

  // Race: two simultaneous requests for the same empty slot — exactly one wins.
  const race = await Promise.all([
    service.bookTopic(
      SAMPLE_ID,
      'topic_3',
      samplePayload({ students: ['متسابق أول كامل', 'متسابق ثاني كامل', 'متسابق ثالث كامل'] }),
    ),
    service.bookTopic(
      SAMPLE_ID,
      'topic_3',
      samplePayload({ students: ['متسابق آخر أول', 'متسابق آخر ثاني', 'متسابق آخر ثالث'] }),
    ),
  ]);
  assert.equal(race.filter((result) => result.ok).length, 1);
  assert.deepEqual(race.find((result) => !result.ok), { ok: false, reason: 'SLOT_TAKEN' });

  // Missing rounds / invalid ids.
  assert.deepEqual(await service.bookTopic('missing', 'topic_1', samplePayload()), {
    ok: false,
    reason: 'ROUND_NOT_FOUND',
  });
  assert.deepEqual(await service.bookTopic('bad/id', 'topic_1', samplePayload()), {
    ok: false,
    reason: 'ROUND_NOT_FOUND',
  });
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'bad/id', samplePayload()), {
    ok: false,
    reason: 'INVALID_INPUT',
  });

  // Invalid payloads never touch storage.
  const beforeInvalid = storage.getItem(DATA_KEY);
  const invalidPayloads = [
    null,
    {},
    { students: [], bookedAt: '2026-12-31T19:00:00.000Z' },
    { students: 'not-an-array', bookedAt: '2026-12-31T19:00:00.000Z' },
    { students: ['   '], bookedAt: '2026-12-31T19:00:00.000Z' },
    { students: ['أحمد علي', 'سارة محمد', 'ليث حسن'] },
    { students: ['أحمد علي', 'سارة محمد', 'ليث حسن'], bookedAt: 'not-a-date' },
    { students: ['أحمد علي', 'سارة محمد', 'ليث حسن'], bookedAt: 12345 },
  ];

  for (const invalidPayload of invalidPayloads) {
    assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_4', invalidPayload), {
      ok: false,
      reason: 'INVALID_PAYLOAD',
    });
  }
  assert.equal(storage.getItem(DATA_KEY), beforeInvalid);

  // Note policy: integer-keyed students object is accepted, disabled notes are dropped.
  await signIn(service);
  assert.equal(
    (await service.createRound(roundInput({ id: 'r_no_note', allowNote: false, noteRequired: true, topics: ['موضوع'] }), false)).ok,
    true,
  );
  assert.deepEqual(
    await service.bookTopic('r_no_note', 'topic_1', {
      students: { 0: 'طالب أول كامل', 1: 'طالب ثاني كامل' },
      note: 'ملاحظة يجب تجاهلها',
      bookedAt: '2026-12-31T20:00:00.000Z',
    }),
    { ok: true },
  );
  assert.deepEqual(readData(storage).roundBookings.r_no_note.topic_1, {
    students: ['طالب أول كامل', 'طالب ثاني كامل'],
    note: '',
    bookedAt: '2026-12-31T20:00:00.000Z',
  });

  // allowNote true with no note stores an empty string.
  assert.equal(
    (await service.createRound(roundInput({ id: 'r_note', allowNote: true, topics: ['موضوع'] }), false)).ok,
    true,
  );
  assert.deepEqual(
    await service.bookTopic('r_note', 'topic_1', {
      students: ['طالب أول كامل', 'طالب ثاني كامل'],
      bookedAt: '2026-12-31T20:05:00.000Z',
    }),
    { ok: true },
  );
  assert.equal(readData(storage).roundBookings.r_note.topic_1.note, '');

  // Locked and archived rounds block booking.
  assert.deepEqual(await service.updateRoundMeta(SAMPLE_ID, { locked: true }), { ok: true });
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_4', samplePayload()), {
    ok: false,
    reason: 'ROUND_LOCKED',
  });

  assert.deepEqual(await service.updateRoundMeta(SAMPLE_ID, { locked: false, archived: true }), { ok: true });
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_4', samplePayload()), {
    ok: false,
    reason: 'ROUND_ARCHIVED',
  });

  assert.deepEqual(await service.updateRoundMeta(SAMPLE_ID, { archived: false }), { ok: true });
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_4', samplePayload()), { ok: true });
});

test('updateBooking updates existing bookings as admin, preserves omitted fields and clears notes when disabled', async () => {
  const { service, storage } = createHarness();
  await signIn(service);

  const bookingCalls = [];
  service.subscribeRoundBookings(SAMPLE_ID, (value) => bookingCalls.push(value));

  // Students only: note and bookedAt are preserved.
  assert.deepEqual(
    await service.updateBooking(SAMPLE_ID, 'topic_1', {
      students: ['  اسم   جديد أول ', 'اسم جديد ثاني', 'اسم جديد ثالث'],
    }),
    { ok: true },
  );
  let booking = readData(storage).roundBookings[SAMPLE_ID].topic_1;
  assert.deepEqual(booking, {
    students: ['اسم جديد أول', 'اسم جديد ثاني', 'اسم جديد ثالث'],
    note: 'شعبة أ',
    bookedAt: '2026-12-31T18:05:00.000Z',
  });
  assert.deepEqual(bookingCalls.at(-1).topic_1, booking);

  // Note only: students and bookedAt are preserved, whitespace is collapsed.
  assert.deepEqual(await service.updateBooking(SAMPLE_ID, 'topic_1', { note: '  شعبة   ب ' }), { ok: true });
  booking = readData(storage).roundBookings[SAMPLE_ID].topic_1;
  assert.deepEqual(booking, {
    students: ['اسم جديد أول', 'اسم جديد ثاني', 'اسم جديد ثالث'],
    note: 'شعبة ب',
    bookedAt: '2026-12-31T18:05:00.000Z',
  });

  // Explicit empty note + bookedAt update.
  assert.deepEqual(
    await service.updateBooking(SAMPLE_ID, 'topic_1', { note: '', bookedAt: '2027-01-01T10:30:00.000Z' }),
    { ok: true },
  );
  booking = readData(storage).roundBookings[SAMPLE_ID].topic_1;
  assert.deepEqual(booking, {
    students: ['اسم جديد أول', 'اسم جديد ثاني', 'اسم جديد ثالث'],
    note: '',
    bookedAt: '2027-01-01T10:30:00.000Z',
  });

  // Invalid payloads, missing bookings and missing rounds.
  const beforeInvalid = storage.getItem(DATA_KEY);
  const invalidPayloads = [
    null,
    'bad',
    { students: [] },
    { students: 'not-an-array' },
    { students: ['   '] },
    { bookedAt: 'not-a-date' },
    { bookedAt: 12345 },
  ];

  for (const invalidPayload of invalidPayloads) {
    assert.deepEqual(await service.updateBooking(SAMPLE_ID, 'topic_1', invalidPayload), {
      ok: false,
      reason: 'INVALID_PAYLOAD',
    });
  }
  assert.equal(storage.getItem(DATA_KEY), beforeInvalid);

  assert.deepEqual(await service.updateBooking(SAMPLE_ID, 'topic_99', { note: 'x' }), {
    ok: false,
    reason: 'BOOKING_NOT_FOUND',
  });
  assert.deepEqual(await service.updateBooking('missing', 'topic_1', { note: 'x' }), {
    ok: false,
    reason: 'ROUND_NOT_FOUND',
  });
  assert.deepEqual(await service.updateBooking(SAMPLE_ID, 'bad/id', { note: 'x' }), {
    ok: false,
    reason: 'INVALID_INPUT',
  });

  // Admins may still moderate bookings in locked/archived rounds.
  assert.deepEqual(await service.updateRoundMeta(SAMPLE_ID, { locked: true, archived: true }), { ok: true });
  assert.deepEqual(await service.updateBooking(SAMPLE_ID, 'topic_1', { note: 'أرشفة' }), { ok: true });
  assert.equal(readData(storage).roundBookings[SAMPLE_ID].topic_1.note, 'أرشفة');

  // Rounds without notes never keep a note, even during admin edits.
  assert.equal(
    (await service.createRound(roundInput({ id: 'r_no_note', allowNote: false, topics: ['موضوع'] }), false)).ok,
    true,
  );
  assert.deepEqual(
    await service.bookTopic('r_no_note', 'topic_1', {
      students: ['طالب أول كامل', 'طالب ثاني كامل'],
      note: 'ملاحظة',
      bookedAt: '2026-12-31T19:00:00.000Z',
    }),
    { ok: true },
  );
  assert.deepEqual(
    await service.updateBooking('r_no_note', 'topic_1', {
      note: 'محاولة ملاحظة',
      students: ['طالب معدل أول', 'طالب معدل ثاني'],
    }),
    { ok: true },
  );
  assert.deepEqual(readData(storage).roundBookings.r_no_note.topic_1, {
    students: ['طالب معدل أول', 'طالب معدل ثاني'],
    note: '',
    bookedAt: '2026-12-31T19:00:00.000Z',
  });
});

test('cancelBooking removes a single booking idempotently and frees the slot', async () => {
  const { service, storage } = createHarness();
  await signIn(service);

  const bookingCalls = [];
  service.subscribeRoundBookings(SAMPLE_ID, (value) => bookingCalls.push(value));

  assert.deepEqual(await service.cancelBooking(SAMPLE_ID, 'topic_1'), { ok: true });
  assert.equal(readData(storage).roundBookings[SAMPLE_ID], undefined);
  assert.deepEqual(bookingCalls.at(-1), {});

  const countAfterCancel = bookingCalls.length;
  assert.deepEqual(await service.cancelBooking(SAMPLE_ID, 'topic_1'), { ok: true });
  assert.equal(bookingCalls.length, countAfterCancel, 'cancelling an absent booking is a silent no-op');

  // The freed slot can be booked again.
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_1', samplePayload({ note: 'شعبة جديدة' })), { ok: true });
  assert.equal(readData(storage).roundBookings[SAMPLE_ID].topic_1.note, 'شعبة جديدة');

  assert.deepEqual(await service.cancelBooking(SAMPLE_ID, 'bad/id'), { ok: false, reason: 'INVALID_INPUT' });
  assert.deepEqual(await service.cancelBooking('bad/id', 'topic_1'), { ok: false, reason: 'ROUND_NOT_FOUND' });
});

test('resetRoundBookings clears only the selected round and is idempotent', async () => {
  const { service, storage } = createHarness();
  await signIn(service);

  assert.equal((await service.createRound(roundInput({ id: 'r_2' }), false)).ok, true);
  assert.deepEqual(await service.bookTopic('r_2', 'topic_1', bookingPayload2()), { ok: true });
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_2', samplePayload()), { ok: true });

  const sampleCalls = [];
  const secondCalls = [];
  service.subscribeRoundBookings(SAMPLE_ID, (value) => sampleCalls.push(value));
  service.subscribeRoundBookings('r_2', (value) => secondCalls.push(value));

  assert.deepEqual(await service.resetRoundBookings('r_2'), { ok: true });
  const data = readData(storage);
  assert.equal(data.roundBookings.r_2, undefined);
  assert.ok(data.roundBookings[SAMPLE_ID].topic_1);
  assert.ok(data.roundBookings[SAMPLE_ID].topic_2);
  assert.deepEqual(secondCalls.at(-1), {});
  assert.equal(sampleCalls.length, 1, 'other rounds must not be re-emitted or cleared');

  const secondCount = secondCalls.length;
  assert.deepEqual(await service.resetRoundBookings('r_2'), { ok: true });
  assert.equal(secondCalls.length, secondCount);
  assert.deepEqual(await service.resetRoundBookings('bad/id'), { ok: false, reason: 'INVALID_INPUT' });
});

// ---------------------------------------------------------------------------
// Read normalization, cross-tab sync and storage failures
// ---------------------------------------------------------------------------

test('integer-keyed Firebase objects for topics and students are normalized to arrays on read', () => {
  const fake = createFakeStorage();
  fake.storage.setItem(
    DATA_KEY,
    JSON.stringify({
      activeRoundId: 'r_1',
      roundsMeta: {
        r_1: {
          id: 'r_1',
          title: 'جولة اختبار',
          course: 'مادة اختبار',
          teamSize: 2,
          allowNote: true,
          noteRequired: false,
          locked: false,
          archived: false,
          createdAt: NOW,
          topics: {
            0: 'الموضوع الأول',
            1: 'الموضوع الثاني',
            2: 'الموضوع الثالث',
          },
        },
        r_bad: 'not-a-round',
      },
      roundBookings: {
        r_1: {
          topic_1: {
            students: { 0: 'الطالب الأول', 1: 'الطالب الثاني' },
            note: 'ملاحظة',
            bookedAt: NOW,
          },
          broken_topic: 'oops',
        },
      },
    }),
  );

  const service = createStorageService(
    {},
    { storage: fake.storage, eventTarget: null, now: () => NOW, dataKey: DATA_KEY, adminKey: ADMIN_KEY },
  );

  const metas = [];
  const bookings = [];
  service.subscribeRoundsMeta((value) => metas.push(value));
  service.subscribeRoundBookings('r_1', (value) => bookings.push(value));

  assert.deepEqual(Object.keys(metas[0]), ['r_1']);
  assert.ok(Array.isArray(metas[0].r_1.topics));
  assert.deepEqual(metas[0].r_1.topics, ['الموضوع الأول', 'الموضوع الثاني', 'الموضوع الثالث']);

  assert.deepEqual(Object.keys(bookings[0]), ['topic_1'], 'non-object bookings are skipped');
  assert.ok(Array.isArray(bookings[0].topic_1.students));
  assert.deepEqual(bookings[0].topic_1.students, ['الطالب الأول', 'الطالب الثاني']);

  // Invalid round ids notify once with an empty object and return a safe no-op unsubscribe.
  const invalidCalls = [];
  const unsub = service.subscribeRoundBookings('bad/id', (value) => invalidCalls.push(value));
  assert.deepEqual(invalidCalls, [{}]);
  unsub();
  assert.equal(typeof unsub, 'function');

  service.dispose();
});

test('cross-tab storage events propagate data and auth updates and only notify affected round listeners', async () => {
  const shared = createFakeStorage();
  const targetA = createFakeEventTarget();
  const targetB = createFakeEventTarget();
  const baseDeps = { storage: shared.storage, now: () => NOW, dataKey: DATA_KEY, adminKey: ADMIN_KEY };

  const adapterA = createStorageService({}, { ...baseDeps, eventTarget: targetA });
  const adapterB = createStorageService({}, { ...baseDeps, eventTarget: targetB });

  const activeB = [];
  const metaB = [];
  const sampleB = [];
  const secondB = [];
  const authB = [];

  const unsubActive = adapterB.subscribeActiveRoundId((value) => activeB.push(value));
  const unsubMeta = adapterB.subscribeRoundsMeta((value) => metaB.push(value));
  const unsubSample = adapterB.subscribeRoundBookings(SAMPLE_ID, (value) => sampleB.push(value));
  const unsubSecond = adapterB.subscribeRoundBookings('r_2026_w02', (value) => secondB.push(value));
  const unsubAuth = adapterB.onAuthChange((user) => authB.push(user));

  assert.deepEqual(activeB, [SAMPLE_ID]);
  assert.equal(metaB.length, 1);
  assert.equal(sampleB.length, 1);
  assert.deepEqual(secondB, [{}]);
  assert.deepEqual(authB, [null]);

  // 1) Another tab books a topic in the sample round.
  const beforeBook = shared.storage.getItem(DATA_KEY);
  assert.deepEqual(await adapterA.bookTopic(SAMPLE_ID, 'topic_2', samplePayload()), { ok: true });
  const afterBook = shared.storage.getItem(DATA_KEY);
  targetB.dispatch('storage', { key: DATA_KEY, oldValue: beforeBook, newValue: afterBook });

  assert.equal(sampleB.length, 2);
  assert.deepEqual(sampleB.at(-1).topic_2.students, ['طالب أول كامل', 'طالب ثاني كامل', 'طالب ثالث كامل']);
  assert.ok(sampleB.at(-1).topic_1);
  assert.equal(activeB.length, 1, 'booking must not notify active-round listeners');
  assert.equal(metaB.length, 1, 'booking must not notify metadata listeners');
  assert.equal(secondB.length, 1, 'other round listeners must stay untouched');
  assert.equal(authB.length, 1);

  // 2) Another tab signs in as demo admin.
  const adminBefore = shared.storage.getItem(ADMIN_KEY);
  await signIn(adapterA);
  const adminAfter = shared.storage.getItem(ADMIN_KEY);
  targetB.dispatch('storage', { key: ADMIN_KEY, oldValue: adminBefore, newValue: adminAfter });

  assert.equal(authB.length, 2);
  assert.deepEqual(authB.at(-1), { uid: 'demo-admin', email: 'admin@example.com', isDemo: true });
  assert.equal(sampleB.length, 2);

  // 3) Another tab creates a round and makes it active.
  const beforeCreate = shared.storage.getItem(DATA_KEY);
  const created = await adapterA.createRound(roundInput({ id: 'r_2026_w02' }), true);
  assert.equal(created.ok, true);
  const afterCreate = shared.storage.getItem(DATA_KEY);
  targetB.dispatch('storage', { key: DATA_KEY, oldValue: beforeCreate, newValue: afterCreate });

  assert.deepEqual(activeB, [SAMPLE_ID, 'r_2026_w02']);
  assert.equal(metaB.length, 2);
  assert.ok(metaB.at(-1).r_2026_w02);
  assert.ok(metaB.at(-1)[SAMPLE_ID]);
  assert.equal(sampleB.length, 2, 'unchanged round bookings must not be re-emitted');
  assert.equal(secondB.length, 1);

  // 4) Another tab books a topic in the new round.
  const beforeSecondBook = shared.storage.getItem(DATA_KEY);
  assert.deepEqual(await adapterA.bookTopic('r_2026_w02', 'topic_1', bookingPayload2()), { ok: true });
  const afterSecondBook = shared.storage.getItem(DATA_KEY);
  targetB.dispatch('storage', { key: DATA_KEY, oldValue: beforeSecondBook, newValue: afterSecondBook });

  assert.equal(secondB.length, 2);
  assert.equal(secondB.at(-1).topic_1.students[0], 'طالب أول كامل');
  assert.equal(sampleB.length, 2);
  assert.equal(activeB.length, 2);
  assert.equal(metaB.length, 2);

  // Adapter B can now perform admin writes because the demo admin session synced.
  assert.deepEqual(await adapterB.updateRoundMeta('r_2026_w02', { locked: true }), { ok: true });
  assert.equal(readData(shared.storage).roundsMeta.r_2026_w02.locked, true);
  assert.deepEqual(await adapterA.bookTopic('r_2026_w02', 'topic_2', bookingPayload2()), {
    ok: false,
    reason: 'ROUND_LOCKED',
  });

  // 5) localStorage.clear() in another tab (event.key === null): everything reloads/reseeds.
  shared.storage.removeItem(DATA_KEY);
  shared.storage.removeItem(ADMIN_KEY);

  const countsBeforeClear = {
    active: activeB.length,
    meta: metaB.length,
    sample: sampleB.length,
    second: secondB.length,
    auth: authB.length,
  };
  targetB.dispatch('storage', { key: null, oldValue: null, newValue: null });

  assert.equal(activeB.length, countsBeforeClear.active + 1);
  assert.equal(activeB.at(-1), SAMPLE_ID);
  assert.equal(authB.length, countsBeforeClear.auth + 1);
  assert.equal(authB.at(-1), null);
  assert.equal(metaB.length, countsBeforeClear.meta + 1);
  assert.deepEqual(Object.keys(metaB.at(-1)), [SAMPLE_ID]);
  assert.equal(sampleB.length, countsBeforeClear.sample + 1);
  assert.deepEqual(Object.keys(sampleB.at(-1)), ['topic_1']);
  assert.equal(secondB.length, countsBeforeClear.second + 1);
  assert.deepEqual(secondB.at(-1), {});

  // Unsubscribe is idempotent; dispose removes the storage listener and detaches streams.
  unsubSecond();
  unsubSecond();
  const sampleCountBeforeDispose = sampleB.length;
  adapterB.dispose();
  assert.equal(targetB.listenerCount('storage'), 0);

  const beforeFinalWrite = shared.storage.getItem(DATA_KEY);
  await signIn(adapterA);
  const finalRound = await adapterA.createRound(roundInput({ id: 'r_final', teamSize: 1, topics: ['موضوع'] }), false);
  assert.equal(finalRound.ok, true);
  targetB.dispatch('storage', {
    key: DATA_KEY,
    oldValue: beforeFinalWrite,
    newValue: shared.storage.getItem(DATA_KEY),
  });
  assert.equal(sampleB.length, sampleCountBeforeDispose, 'disposed adapter must not notify');

  unsubActive();
  unsubMeta();
  unsubSample();
  unsubAuth();
  adapterA.dispose();
});

test('storage write failures return STORAGE_ERROR without notifying subscribers or mutating state', async () => {
  const { service, storage, control, target } = createHarness();
  const metas = [];
  const authSeen = [];
  const bookingCalls = [];

  service.subscribeRoundsMeta((value) => metas.push(value));
  service.onAuthChange((user) => authSeen.push(user));
  service.subscribeRoundBookings(SAMPLE_ID, (value) => bookingCalls.push(value));

  const before = storage.getItem(DATA_KEY);
  control.failWrites = true;

  assert.deepEqual(await service.signInAdmin('admin@example.com', 'test-password'), {
    ok: false,
    reason: 'STORAGE_ERROR',
  });
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_2', samplePayload()), {
    ok: false,
    reason: 'STORAGE_ERROR',
  });
  assert.equal(storage.getItem(DATA_KEY), before);
  assert.equal(metas.length, 1);
  assert.deepEqual(authSeen, [null]);
  assert.equal(bookingCalls.length, 1);

  // Let writes succeed again, sign in, and create a second round.
  control.failWrites = false;
  await signIn(service);
  assert.equal((await service.createRound(roundInput({ id: 'r_2' }), false)).ok, true);

  const metaCount = metas.length;
  const dataBeforeFailure = storage.getItem(DATA_KEY);
  control.failWrites = true;

  assert.deepEqual(await service.createRound(roundInput({ id: 'r_3' }), true), {
    ok: false,
    reason: 'STORAGE_ERROR',
  });
  assert.deepEqual(await service.setActiveRound('r_2'), { ok: false, reason: 'STORAGE_ERROR' });
  assert.deepEqual(await service.updateRoundMeta('r_2', { locked: true }), { ok: false, reason: 'STORAGE_ERROR' });
  assert.deepEqual(await service.signOutAdmin(), { ok: false, reason: 'STORAGE_ERROR' });

  assert.equal(storage.getItem(DATA_KEY), dataBeforeFailure);
  assert.equal(metas.length, metaCount);

  // Failed signOut leaves the admin session intact.
  control.failWrites = false;
  assert.deepEqual(await service.setActiveRound('r_2'), { ok: true });
  assert.equal(readData(storage).activeRoundId, 'r_2');
  assert.equal(target.listenerCount('storage'), 1);
});

test('adminOverride lets a signed-in demo admin add bookings to locked/archived rounds only', async () => {
  const { service, storage } = createHarness();
  await signIn(service);

  assert.deepEqual(await service.updateRoundMeta(SAMPLE_ID, { locked: true, archived: true }), { ok: true });

  const payload = samplePayload({ note: 'شعبة إدارية' });

  // Normal student flow still respects locked/archived rounds, even for the admin.
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_2', payload), {
    ok: false,
    reason: 'ROUND_ARCHIVED',
  });
  assert.equal(readData(storage).roundBookings[SAMPLE_ID].topic_2, undefined);

  // Explicit admin override allows adding a booking on an archived + locked round.
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_2', payload, { adminOverride: true }), { ok: true });
  assert.deepEqual(readData(storage).roundBookings[SAMPLE_ID].topic_2, {
    students: ['طالب أول كامل', 'طالب ثاني كامل', 'طالب ثالث كامل'],
    note: 'شعبة إدارية',
    bookedAt: '2026-12-31T19:00:00.000Z',
  });

  // Override never overwrites an occupied slot.
  assert.deepEqual(
    await service.bookTopic(SAMPLE_ID, 'topic_2', samplePayload({ note: 'محاولة' }), { adminOverride: true }),
    { ok: false, reason: 'SLOT_TAKEN' },
  );

  // The flag is ignored for non-admins, who still hit the lock guard.
  assert.deepEqual(await service.updateRoundMeta(SAMPLE_ID, { locked: true, archived: false }), { ok: true });
  await service.signOutAdmin();
  assert.deepEqual(await service.bookTopic(SAMPLE_ID, 'topic_3', samplePayload(), { adminOverride: true }), {
    ok: false,
    reason: 'ROUND_LOCKED',
  });
  assert.equal(readData(storage).roundBookings[SAMPLE_ID].topic_3, undefined);
});

// ---------------------------------------------------------------------------
// Permanent round deletion
// ---------------------------------------------------------------------------

test('deleteRound requires admin auth and returns ROUND_NOT_FOUND for missing rounds', async () => {
  const { service, storage } = createHarness();
  const before = storage.getItem(DATA_KEY);

  assert.deepEqual(await service.deleteRound(SAMPLE_ID), { ok: false, reason: 'PERMISSION_DENIED' });
  assert.equal(storage.getItem(DATA_KEY), before);

  await signIn(service);
  assert.deepEqual(await service.deleteRound('r_missing'), { ok: false, reason: 'ROUND_NOT_FOUND' });
  assert.deepEqual(await service.deleteRound('bad/id'), { ok: false, reason: 'ROUND_NOT_FOUND' });
  assert.equal(storage.getItem(DATA_KEY), before);

  await service.signOutAdmin();
  assert.deepEqual(await service.deleteRound(SAMPLE_ID), { ok: false, reason: 'PERMISSION_DENIED' });
  assert.equal(storage.getItem(DATA_KEY), before);
});

test('deleteRound removes an inactive round and its bookings without changing the active round', async () => {
  const { service, storage } = createHarness();
  await signIn(service);

  assert.equal(
    (await service.createRound(roundInput({ id: 'r_2', title: 'جولة غير نشطة', topics: ['موضوع'] }), false)).ok,
    true,
  );
  assert.deepEqual(await service.bookTopic('r_2', 'topic_1', bookingPayload2()), { ok: true });

  const sampleBookingBefore = readData(storage).roundBookings[SAMPLE_ID].topic_1;
  const metaCalls = [];
  const activeCalls = [];
  const bookingCalls = [];
  service.subscribeRoundsMeta((value) => metaCalls.push(value));
  service.subscribeActiveRoundId((value) => activeCalls.push(value));
  service.subscribeRoundBookings('r_2', (value) => bookingCalls.push(value));

  assert.equal(activeCalls.length, 1);
  assert.equal(activeCalls[0], SAMPLE_ID);
  assert.ok(bookingCalls[0].topic_1);

  assert.deepEqual(await service.deleteRound('r_2'), { ok: true });

  const data = readData(storage);
  assert.equal(data.roundsMeta.r_2, undefined);
  assert.equal(data.roundBookings.r_2, undefined);
  assert.equal(data.activeRoundId, SAMPLE_ID);
  assert.ok(data.roundsMeta[SAMPLE_ID]);
  assert.deepEqual(data.roundBookings[SAMPLE_ID].topic_1, sampleBookingBefore);

  assert.equal(metaCalls.at(-1).r_2, undefined);
  assert.ok(metaCalls.at(-1)[SAMPLE_ID]);
  assert.deepEqual(bookingCalls.at(-1), {});
  assert.equal(activeCalls.length, 1, 'deleting an inactive round must not emit activeRoundId');
});

test('deleteRound on the active round falls back to the next non-archived round', async () => {
  const times = [
    '2026-12-31T18:00:00.000Z',
    '2026-12-31T18:10:00.000Z',
    '2026-12-31T18:20:00.000Z',
    '2026-12-31T18:30:00.000Z',
  ];
  let timeIndex = 0;
  const { service, storage } = createHarness({
    now: () => times[Math.min(timeIndex++, times.length - 1)],
  });
  await signIn(service);

  assert.equal(
    (await service.createRound(roundInput({ id: 'r_arch', title: 'جولة مؤرشفة', topics: ['موضوع'] }), false)).ok,
    true,
  );
  assert.deepEqual(await service.updateRoundMeta('r_arch', { archived: true }), { ok: true });
  assert.equal(
    (await service.createRound(roundInput({ id: 'r_open_old', title: 'جولة مفتوحة أقدم', topics: ['موضوع'] }), false)).ok,
    true,
  );
  assert.equal(
    (await service.createRound(roundInput({ id: 'r_open_new', title: 'جولة نشطة', topics: ['موضوع'] }), true)).ok,
    true,
  );

  let data = readData(storage);
  assert.equal(data.activeRoundId, 'r_open_new');
  assert.equal(data.roundsMeta.r_open_new.createdAt, times[3]);
  assert.equal(data.roundsMeta.r_open_old.createdAt, times[2]);
  assert.deepEqual(await service.bookTopic('r_open_new', 'topic_1', bookingPayload2()), { ok: true });

  const metaCalls = [];
  const activeCalls = [];
  const bookingCalls = [];
  service.subscribeRoundsMeta((value) => metaCalls.push(value));
  service.subscribeActiveRoundId((value) => activeCalls.push(value));
  service.subscribeRoundBookings('r_open_new', (value) => bookingCalls.push(value));

  assert.equal(activeCalls.length, 1);
  assert.equal(activeCalls[0], 'r_open_new');
  assert.ok(bookingCalls[0].topic_1);

  assert.deepEqual(await service.deleteRound('r_open_new'), { ok: true });

  data = readData(storage);
  assert.equal(data.roundsMeta.r_open_new, undefined);
  assert.equal(data.roundBookings.r_open_new, undefined);
  assert.equal(data.activeRoundId, 'r_open_old');
  assert.ok(data.roundsMeta.r_arch && data.roundsMeta.r_arch.archived);
  assert.ok(data.roundsMeta.r_open_old);
  assert.ok(data.roundsMeta[SAMPLE_ID]);

  assert.equal(metaCalls.at(-1).r_open_new, undefined);
  assert.ok(metaCalls.at(-1).r_open_old);
  assert.equal(activeCalls.length, 2);
  assert.equal(activeCalls.at(-1), 'r_open_old');
  assert.deepEqual(bookingCalls.at(-1), {});
});

test('deleteRound falls back to an archived round when no non-archived rounds remain', async () => {
  const { service, storage } = createHarness();
  await signIn(service);

  assert.equal(
    (await service.createRound(roundInput({ id: 'r_arch2', title: 'الجولة المؤرشفة المتبقية', topics: ['موضوع'] }), false)).ok,
    true,
  );
  assert.deepEqual(await service.updateRoundMeta('r_arch2', { archived: true }), { ok: true });
  assert.deepEqual(await service.updateRoundMeta(SAMPLE_ID, { archived: true }), { ok: true });

  const activeCalls = [];
  service.subscribeActiveRoundId((value) => activeCalls.push(value));
  assert.equal(activeCalls[0], SAMPLE_ID);

  assert.deepEqual(await service.deleteRound(SAMPLE_ID), { ok: true });

  const data = readData(storage);
  assert.equal(data.activeRoundId, 'r_arch2');
  assert.equal(data.roundsMeta[SAMPLE_ID], undefined);
  assert.equal(data.roundBookings[SAMPLE_ID], undefined);
  assert.ok(data.roundsMeta.r_arch2 && data.roundsMeta.r_arch2.archived);
  assert.equal(activeCalls.at(-1), 'r_arch2');
});

test('deleteRound on the last remaining round clears activeRoundId and notifies subscribers', async () => {
  const { service, storage } = createHarness();
  const metaCalls = [];
  const activeCalls = [];
  const bookingCalls = [];
  service.subscribeRoundsMeta((value) => metaCalls.push(value));
  service.subscribeActiveRoundId((value) => activeCalls.push(value));
  service.subscribeRoundBookings(SAMPLE_ID, (value) => bookingCalls.push(value));

  assert.deepEqual(Object.keys(metaCalls[0]), [SAMPLE_ID]);
  assert.equal(activeCalls[0], SAMPLE_ID);
  assert.deepEqual(Object.keys(bookingCalls[0]), ['topic_1']);

  await signIn(service);
  assert.deepEqual(await service.deleteRound(SAMPLE_ID), { ok: true });

  const data = readData(storage);
  assert.deepEqual(data.roundsMeta, {});
  assert.deepEqual(data.roundBookings, {});
  assert.equal(data.activeRoundId, null);
  assert.deepEqual(metaCalls.at(-1), {});
  assert.equal(activeCalls.at(-1), null);
  assert.deepEqual(bookingCalls.at(-1), {});

  // With zero rounds left, the admin can still create a fresh first round.
  assert.equal(
    (await service.createRound(roundInput({ id: 'r_first', title: 'الجولة الأولى', topics: ['موضوع'] }), true)).ok,
    true,
  );
  assert.equal(readData(storage).activeRoundId, 'r_first');
});