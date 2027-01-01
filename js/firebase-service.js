/**
 * Unified storage adapter for the Research & Report Booking Portal.
 *
 * - Live mode: Firebase JS SDK v10.13.1 (loaded dynamically from gstatic) when
 *   both `apiKey` and `databaseURL` are provided.
 * - Demo mode: a full LocalStorage adapter with identical behaviour, seeded
 *   with one realistic Arabic round on first boot, and cross-tab sync through
 *   the browser `storage` event.
 *
 * No secrets or hardcoded passwords live in this file. Demo admin sign-in
 * accepts any valid email and non-empty password because it is only a local,
 * offline simulation; real deployments authenticate through Firebase Auth and
 * enforce access in `database.rules.json`.
 */

import { cleanName } from './utils.js';

export const DEMO_DATA_KEY = 'research_portal_demo_platform_v1';
export const DEMO_ADMIN_KEY = 'research_portal_demo_admin_v1';

const FIREBASE_APP_NAME = 'research-portal';
const DEMO_ADMIN_UID = 'demo-admin';

const SAMPLE_ROUND_ID = 'r_2026_w01';

const SAMPLE_TOPICS = Object.freeze([
  'أثر الذكاء الاصطناعي في تشخيص الأمراض باستخدام الصور الطبية',
  'تصميم نظام إدارة مكتبة جامعية باستخدام قواعد البيانات السحابية',
  'التكامل بين AutoCAD و Civil 3D في نمذجة المنشآت الهندسية',
  'أمن معلومات إنترنت الأشياء في المنازل الذكية',
  'بناء تطبيق ويب متجاوب لإدارة البحوث الجامعية',
]);

const UNSAFE_KEY_CHARS = /[.#$\[\]/\u0000-\u001F\u007F]/;
const RESERVED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function textValue(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/**
 * RTDB keys cannot be empty, contain . # $ [ ] / or control characters, and
 * must not collide with JavaScript object prototype names.
 */
function isSafeKey(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value === value.trim() &&
    !UNSAFE_KEY_CHARS.test(value) &&
    !RESERVED_KEYS.has(value)
  );
}

function isLiveConfig(config) {
  return (
    isRecord(config) &&
    typeof config.apiKey === 'string' &&
    config.apiKey.trim() !== '' &&
    typeof config.databaseURL === 'string' &&
    config.databaseURL.trim() !== ''
  );
}

function safeInvoke(callback, value) {
  try {
    callback(value);
  } catch (error) {
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error('Storage subscription callback failed:', error);
    }
  }
}

function normalizeActiveRoundId(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function getOwnRecord(container, key) {
  if (!isRecord(container) || !hasOwn(container, key)) return null;
  const value = container[key];
  return isRecord(value) ? value : null;
}

/** Firebase RTDB may return arrays as integer-keyed objects; normalize both shapes. */
function toList(value) {
  if (Array.isArray(value)) return value;
  if (isRecord(value)) return Object.values(value);
  return [];
}

function normalizeStringList(value) {
  const result = [];
  for (const item of toList(value)) {
    const text = cleanName(item);
    if (text) result.push(text);
  }
  return result;
}

function normalizeTeamSizeValue(value) {
  return Number.isInteger(value) && value >= 1 && value <= 6 ? value : null;
}

function normalizeTopicsInput(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) && !isRecord(value)) return null;
  return normalizeStringList(value);
}

// ---------------------------------------------------------------------------
// Shared read normalizers (used in both live Firebase and demo modes)
// ---------------------------------------------------------------------------

function normalizeRound(raw, fallbackId = '') {
  const source = isRecord(raw) ? raw : {};
  return {
    id: fallbackId || textValue(source.id),
    title: textValue(source.title),
    course: textValue(source.course),
    teamSize: normalizeTeamSizeValue(source.teamSize) ?? 1,
    allowNote: source.allowNote === true,
    noteRequired: source.noteRequired === true,
    locked: source.locked === true,
    archived: source.archived === true,
    createdAt: textValue(source.createdAt),
    topics: normalizeStringList(source.topics),
  };
}

function normalizeRoundsMeta(raw) {
  if (!isRecord(raw)) return {};
  const result = {};

  for (const [roundId, value] of Object.entries(raw)) {
    if (!isSafeKey(roundId) || !isRecord(value)) continue;
    result[roundId] = normalizeRound(value, roundId);
  }

  return result;
}

function normalizeBooking(raw) {
  if (!isRecord(raw)) return null;
  return {
    students: normalizeStringList(raw.students),
    note: textValue(raw.note),
    bookedAt: textValue(raw.bookedAt),
  };
}

function normalizeRoundBookings(raw) {
  if (!isRecord(raw)) return {};
  const result = {};

  for (const [topicId, value] of Object.entries(raw)) {
    if (!isSafeKey(topicId)) continue;
    const booking = normalizeBooking(value);
    if (booking) result[topicId] = booking;
  }

  return result;
}

// ---------------------------------------------------------------------------
// Shared write helpers
// ---------------------------------------------------------------------------

function generateRoundId() {
  const timestamp = Date.now().toString(36);
  const randomPart = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return `r_${timestamp}_${randomPart}`;
}

function buildRoundForCreate(roundMeta, id, createdAt) {
  if (!isRecord(roundMeta)) return null;

  const teamSize = normalizeTeamSizeValue(roundMeta.teamSize);
  if (teamSize === null) return null;

  const title = cleanName(roundMeta.title);
  const course = cleanName(roundMeta.course);
  if (!title || !course) return null;

  const topics = normalizeTopicsInput(roundMeta.topics);
  if (topics === null) return null;

  return {
    id,
    title,
    course,
    teamSize,
    allowNote: roundMeta.allowNote === true,
    noteRequired: roundMeta.noteRequired === true,
    locked: false,
    archived: false,
    createdAt,
    topics,
  };
}

/**
 * Resolves the round id (explicit and safe, or generated) and normalizes the
 * new round object. Returns null when the input is invalid.
 */
function prepareNewRound(roundMeta, createdAt) {
  if (!isRecord(roundMeta)) return null;

  let id;
  if (roundMeta.id !== undefined && roundMeta.id !== null && String(roundMeta.id).trim() !== '') {
    id = String(roundMeta.id).trim();
    if (!isSafeKey(id)) return null;
  } else {
    id = generateRoundId();
  }

  const round = buildRoundForCreate(roundMeta, id, createdAt);
  return round ? { id, round } : null;
}

/**
 * Normalizes an admin patch for roundsMeta. Returns null for invalid values,
 * or an object with only allowed fields (unknown fields and id/createdAt are ignored).
 */
function normalizeRoundPatch(patch) {
  if (!isRecord(patch)) return null;
  const result = {};

  if (patch.title !== undefined) {
    const title = cleanName(patch.title);
    if (!title) return null;
    result.title = title;
  }

  if (patch.course !== undefined) {
    const course = cleanName(patch.course);
    if (!course) return null;
    result.course = course;
  }

  if (patch.teamSize !== undefined) {
    const teamSize = normalizeTeamSizeValue(patch.teamSize);
    if (teamSize === null) return null;
    result.teamSize = teamSize;
  }

  for (const field of ['allowNote', 'noteRequired', 'locked', 'archived']) {
    if (patch[field] !== undefined) {
      if (typeof patch[field] !== 'boolean') return null;
      result[field] = patch[field];
    }
  }

  if (patch.topics !== undefined) {
    const topics = normalizeTopicsInput(patch.topics);
    if (topics === null) return null;
    result.topics = topics;
  }

  return result;
}

/**
 * Chooses the replacement active round after the current active round is
 * deleted: the newest remaining non-archived round, otherwise the newest
 * remaining round (even if archived), otherwise null.
 * Matches the app's fallback ordering (createdAt desc, then title).
 */
function pickFallbackActiveRoundId(roundsMeta) {
  if (!isRecord(roundsMeta)) return null;

  const rounds = [];
  for (const [roundId, raw] of Object.entries(roundsMeta)) {
    if (!isSafeKey(roundId) || !isRecord(raw)) continue;
    rounds.push(normalizeRound(raw, roundId));
  }

  rounds.sort((a, b) => {
    const dateCompare = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    if (dateCompare !== 0) return dateCompare;
    return String(a.title || '').localeCompare(String(b.title || ''), 'ar');
  });

  const nextOpen = rounds.find((round) => !round.archived);
  return (nextOpen || rounds[0])?.id ?? null;
}

function normalizeBookedAt(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) return null;
  return trimmed;
}

/**
 * Extracts and normalizes booking fields from an input payload.
 * Returns null when the payload is not an object or a required field is invalid.
 */
function extractBookingFields(payload, { requireStudents = false, requireBookedAt = false } = {}) {
  if (!isRecord(payload)) return null;
  const fields = {};

  if (payload.students !== undefined) {
    if (!Array.isArray(payload.students) && !isRecord(payload.students)) return null;
    const students = normalizeStringList(payload.students);
    if (students.length === 0) return null;
    fields.students = students;
  } else if (requireStudents) {
    return null;
  }

  if (payload.bookedAt !== undefined) {
    const bookedAt = normalizeBookedAt(payload.bookedAt);
    if (!bookedAt) return null;
    fields.bookedAt = bookedAt;
  } else if (requireBookedAt) {
    return null;
  }

  if (hasOwn(payload, 'note') && payload.note !== undefined) {
    fields.note = cleanName(payload.note);
  }

  return fields;
}

function buildBookingFromFields(fields, allowNote) {
  return {
    students: fields.students,
    note: allowNote ? (fields.note ?? '') : '',
    bookedAt: fields.bookedAt,
  };
}

function mergeBookingUpdate(existing, fields, allowNote) {
  return {
    students: fields.students !== undefined ? fields.students : existing.students,
    note: allowNote ? (fields.note !== undefined ? fields.note : existing.note) : '',
    bookedAt: fields.bookedAt !== undefined ? fields.bookedAt : existing.bookedAt,
  };
}

// ---------------------------------------------------------------------------
// Demo helpers (LocalStorage + fallback)
// ---------------------------------------------------------------------------

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

function resolveStorage(provided) {
  if (
    provided &&
    typeof provided.getItem === 'function' &&
    typeof provided.setItem === 'function' &&
    typeof provided.removeItem === 'function'
  ) {
    return provided;
  }

  try {
    const browserWindow = typeof globalThis !== 'undefined' ? globalThis.window : undefined;
    const browserStorage = browserWindow ? browserWindow.localStorage : null;
    if (
      browserStorage &&
      typeof browserStorage.getItem === 'function' &&
      typeof browserStorage.setItem === 'function' &&
      typeof browserStorage.removeItem === 'function'
    ) {
      return browserStorage;
    }
  } catch (error) {
    // Access to localStorage can throw (privacy modes, sandboxed iframes).
  }

  return createMemoryStorage();
}

function resolveEventTarget(provided) {
  if (provided !== undefined) {
    return provided &&
      typeof provided.addEventListener === 'function' &&
      typeof provided.removeEventListener === 'function'
      ? provided
      : null;
  }

  try {
    const browserWindow = typeof globalThis !== 'undefined' ? globalThis.window : undefined;
    if (
      browserWindow &&
      typeof browserWindow.addEventListener === 'function' &&
      typeof browserWindow.removeEventListener === 'function'
    ) {
      return browserWindow;
    }
  } catch (error) {
    // Ignore environments without a usable window.
  }

  return null;
}

function createSeedState(timestamp) {
  const createdAt = typeof timestamp === 'string' && timestamp ? timestamp : new Date().toISOString();
  const parsed = Date.parse(createdAt);
  const bookedAt = Number.isNaN(parsed) ? createdAt : new Date(parsed + 5 * 60 * 1000).toISOString();

  return {
    activeRoundId: SAMPLE_ROUND_ID,
    roundsMeta: {
      [SAMPLE_ROUND_ID]: {
        id: SAMPLE_ROUND_ID,
        title: 'بحوث الفصل الأول',
        course: 'هندسة البرمجيات',
        teamSize: 3,
        allowNote: true,
        noteRequired: false,
        locked: false,
        archived: false,
        createdAt,
        topics: [...SAMPLE_TOPICS],
      },
    },
    roundBookings: {
      [SAMPLE_ROUND_ID]: {
        topic_1: {
          students: ['أحمد علي حسن', 'سارة محمد عبد الله', 'ليث كريم جاسم'],
          note: 'شعبة أ',
          bookedAt,
        },
      },
    },
  };
}

function createEmptyState() {
  return { activeRoundId: null, roundsMeta: {}, roundBookings: {} };
}

function parseStoredState(rawText) {
  if (typeof rawText !== 'string' || rawText.trim() === '') return null;

  try {
    const parsed = JSON.parse(rawText);
    if (!isRecord(parsed)) return null;

    return {
      activeRoundId: normalizeActiveRoundId(parsed.activeRoundId),
      roundsMeta: isRecord(parsed.roundsMeta) ? parsed.roundsMeta : {},
      roundBookings: isRecord(parsed.roundBookings) ? parsed.roundBookings : {},
    };
  } catch (error) {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Demo adapter (LocalStorage)
// ---------------------------------------------------------------------------

function createDemoAdapter(dependencies = {}) {
  const options = isRecord(dependencies) ? dependencies : {};
  const dataKey = typeof options.dataKey === 'string' && options.dataKey ? options.dataKey : DEMO_DATA_KEY;
  const adminKey = typeof options.adminKey === 'string' && options.adminKey ? options.adminKey : DEMO_ADMIN_KEY;
  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
  const storage = resolveStorage(options.storage);
  const eventTarget = resolveEventTarget(options.eventTarget);

  const activeSubscribers = new Set();
  const metaSubscribers = new Set();
  const bookingSubscribers = new Map(); // roundId -> Set<entry>
  const authSubscribers = new Set();
  let disposed = false;

  function storageGet(key) {
    try {
      return storage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      storage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function storageRemove(key) {
    try {
      storage.removeItem(key);
      return true;
    } catch (error) {
      return false;
    }
  }

  function loadState() {
    const parsed = parseStoredState(storageGet(dataKey));
    if (parsed) return parsed;

    const seeded = createSeedState(now());
    storageSet(dataKey, JSON.stringify(seeded));
    return seeded;
  }

  function saveState(state) {
    return storageSet(dataKey, JSON.stringify(state));
  }

  function emit(subscribers, getValue) {
    for (const entry of [...subscribers]) {
      safeInvoke(entry, getValue());
    }
  }

  function emitActive(state) {
    if (activeSubscribers.size === 0) return;
    emit(activeSubscribers, () => normalizeActiveRoundId(state.activeRoundId));
  }

  function emitMeta(state) {
    if (metaSubscribers.size === 0) return;
    emit(metaSubscribers, () => normalizeRoundsMeta(state.roundsMeta));
  }

  function emitBookings(roundId, state) {
    const subscribers = bookingSubscribers.get(roundId);
    if (!subscribers || subscribers.size === 0) return;
    emit(subscribers, () => normalizeRoundBookings(getOwnRecord(state.roundBookings, roundId) || {}));
  }

  function getCurrentDemoUser() {
    const raw = storageGet(adminKey);
    if (typeof raw !== 'string' || raw.trim() === '') return null;

    try {
      const parsed = JSON.parse(raw);
      if (!isRecord(parsed) || typeof parsed.email !== 'string' || parsed.email.trim() === '') return null;
      return { uid: DEMO_ADMIN_UID, email: parsed.email.trim(), isDemo: true };
    } catch (error) {
      return null;
    }
  }

  function emitAuth() {
    if (authSubscribers.size === 0) return;
    emit(authSubscribers, getCurrentDemoUser);
  }

  function requireAdmin() {
    return getCurrentDemoUser() ? null : { ok: false, reason: 'PERMISSION_DENIED' };
  }

  function handleStorageEvent(event) {
    if (disposed || !event) return;

    const key = event.key;

    if (key === adminKey) {
      emitAuth();
      return;
    }

    if (key === null) {
      // localStorage.clear() in another tab: reload (and reseed if needed) everything.
      const current = loadState();
      emitActive(current);
      emitMeta(current);
      for (const roundId of [...bookingSubscribers.keys()]) emitBookings(roundId, current);
      emitAuth();
      return;
    }

    if (key !== dataKey) return;

    const current = loadState();
    const previous = parseStoredState(event.oldValue) || createEmptyState();

    if (normalizeActiveRoundId(previous.activeRoundId) !== normalizeActiveRoundId(current.activeRoundId)) {
      emitActive(current);
    }

    if (JSON.stringify(previous.roundsMeta) !== JSON.stringify(current.roundsMeta)) {
      emitMeta(current);
    }

    for (const roundId of [...bookingSubscribers.keys()]) {
      const previousForRound = getOwnRecord(previous.roundBookings, roundId) || {};
      const currentForRound = getOwnRecord(current.roundBookings, roundId) || {};
      if (JSON.stringify(previousForRound) !== JSON.stringify(currentForRound)) {
        emitBookings(roundId, current);
      }
    }
  }

  // First-boot seeding + cross-tab listener.
  loadState();
  if (eventTarget) eventTarget.addEventListener('storage', handleStorageEvent);

  // ----- Auth -----

  function subscribeAuth(callback) {
    if (typeof callback !== 'function') return () => {};
    const entry = (value) => safeInvoke(callback, value);
    authSubscribers.add(entry);
    safeInvoke(entry, getCurrentDemoUser());
    return () => {
      authSubscribers.delete(entry);
    };
  }

  async function signInAdmin(email, password) {
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    if (!EMAIL_PATTERN.test(cleanEmail)) return { ok: false, reason: 'INVALID_EMAIL' };
    if (typeof password !== 'string' || password.trim() === '') return { ok: false, reason: 'MISSING_PASSWORD' };

    if (!storageSet(adminKey, JSON.stringify({ email: cleanEmail }))) {
      return { ok: false, reason: 'STORAGE_ERROR' };
    }

    emitAuth();
    return { ok: true, user: { uid: DEMO_ADMIN_UID, email: cleanEmail, isDemo: true } };
  }

  async function signOutAdmin() {
    if (!storageRemove(adminKey)) return { ok: false, reason: 'STORAGE_ERROR' };
    emitAuth();
    return { ok: true };
  }

  // ----- Subscriptions -----

  function subscribeActiveRoundId(callback) {
    if (typeof callback !== 'function') return () => {};
    const entry = (value) => safeInvoke(callback, value);
    activeSubscribers.add(entry);
    safeInvoke(entry, normalizeActiveRoundId(loadState().activeRoundId));
    return () => {
      activeSubscribers.delete(entry);
    };
  }

  function subscribeRoundsMeta(callback) {
    if (typeof callback !== 'function') return () => {};
    const entry = (value) => safeInvoke(callback, value);
    metaSubscribers.add(entry);
    safeInvoke(entry, normalizeRoundsMeta(loadState().roundsMeta));
    return () => {
      metaSubscribers.delete(entry);
    };
  }

  function subscribeRoundBookings(roundId, callback) {
    if (typeof callback !== 'function') return () => {};

    if (!isSafeKey(roundId)) {
      safeInvoke(callback, {});
      return () => {};
    }

    let subscribers = bookingSubscribers.get(roundId);
    if (!subscribers) {
      subscribers = new Set();
      bookingSubscribers.set(roundId, subscribers);
    }

    const entry = (value) => safeInvoke(callback, value);
    subscribers.add(entry);
    safeInvoke(entry, normalizeRoundBookings(getOwnRecord(loadState().roundBookings, roundId) || {}));

    return () => {
      const current = bookingSubscribers.get(roundId);
      if (!current) return;
      current.delete(entry);
      if (current.size === 0) bookingSubscribers.delete(roundId);
    };
  }

  // ----- Admin round management -----

  async function createRound(roundMeta, setAsActive = false) {
    const denied = requireAdmin();
    if (denied) return denied;

    const prepared = prepareNewRound(roundMeta, now());
    if (!prepared) return { ok: false, reason: 'INVALID_ROUND' };

    const state = loadState();
    if (hasOwn(state.roundsMeta, prepared.id)) return { ok: false, reason: 'ROUND_EXISTS' };

    state.roundsMeta[prepared.id] = prepared.round;
    const activate = setAsActive === true;
    if (activate) state.activeRoundId = prepared.id;

    if (!saveState(state)) return { ok: false, reason: 'STORAGE_ERROR' };

    emitMeta(state);
    if (activate) emitActive(state);

    return { ok: true, roundId: prepared.id, round: prepared.round };
  }

  async function setActiveRound(roundId) {
    const denied = requireAdmin();
    if (denied) return denied;
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

    const state = loadState();
    if (!hasOwn(state.roundsMeta, roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

    const round = normalizeRound(state.roundsMeta[roundId], roundId);
    if (round.archived) return { ok: false, reason: 'ROUND_ARCHIVED' };
    if (state.activeRoundId === roundId) return { ok: true };

    state.activeRoundId = roundId;
    if (!saveState(state)) return { ok: false, reason: 'STORAGE_ERROR' };

    emitActive(state);
    return { ok: true };
  }

  async function updateRoundMeta(roundId, patch) {
    const denied = requireAdmin();
    if (denied) return denied;
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

    const cleanPatch = normalizeRoundPatch(patch);
    if (!cleanPatch) return { ok: false, reason: 'INVALID_ROUND' };

    const state = loadState();
    if (!hasOwn(state.roundsMeta, roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };
    if (Object.keys(cleanPatch).length === 0) return { ok: true };

    state.roundsMeta[roundId] = { ...normalizeRound(state.roundsMeta[roundId], roundId), ...cleanPatch };
    if (!saveState(state)) return { ok: false, reason: 'STORAGE_ERROR' };

    emitMeta(state);
    return { ok: true };
  }

  async function deleteRound(roundId) {
    const denied = requireAdmin();
    if (denied) return denied;
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

    const state = loadState();
    if (!hasOwn(state.roundsMeta, roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

    const wasActive = normalizeActiveRoundId(state.activeRoundId) === roundId;

    delete state.roundsMeta[roundId];
    delete state.roundBookings[roundId];

    if (wasActive) {
      state.activeRoundId = pickFallbackActiveRoundId(state.roundsMeta);
    }

    if (!saveState(state)) return { ok: false, reason: 'STORAGE_ERROR' };

    emitMeta(state);
    emitBookings(roundId, state);
    if (wasActive) emitActive(state);

    return { ok: true };
  }

  // ----- Bookings -----

  async function bookTopic(roundId, topicId, payload, options = {}) {
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };
    if (!isSafeKey(topicId)) return { ok: false, reason: 'INVALID_INPUT' };

    const fields = extractBookingFields(payload, { requireStudents: true, requireBookedAt: true });
    if (!fields) return { ok: false, reason: 'INVALID_PAYLOAD' };

    // Everything below is synchronous: read-check-write cannot interleave with
    // another demo booking in the same tab, so a slot can only be taken once.
    const state = loadState();
    if (!hasOwn(state.roundsMeta, roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

    const round = normalizeRound(state.roundsMeta[roundId], roundId);
    const adminOverride =
      isRecord(options) && options.adminOverride === true && getCurrentDemoUser() !== null;

    if (!adminOverride) {
      if (round.archived) return { ok: false, reason: 'ROUND_ARCHIVED' };
      if (round.locked) return { ok: false, reason: 'ROUND_LOCKED' };
    }

    const roundBookingsRaw = getOwnRecord(state.roundBookings, roundId) || {};
    if (hasOwn(roundBookingsRaw, topicId) && roundBookingsRaw[topicId] !== null && roundBookingsRaw[topicId] !== undefined) {
      return { ok: false, reason: 'SLOT_TAKEN' };
    }

    state.roundBookings[roundId] = {
      ...roundBookingsRaw,
      [topicId]: buildBookingFromFields(fields, round.allowNote),
    };

    if (!saveState(state)) return { ok: false, reason: 'STORAGE_ERROR' };

    emitBookings(roundId, state);
    return { ok: true };
  }

  async function updateBooking(roundId, topicId, payload) {
    const denied = requireAdmin();
    if (denied) return denied;
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };
    if (!isSafeKey(topicId)) return { ok: false, reason: 'INVALID_INPUT' };

    const fields = extractBookingFields(payload);
    if (!fields) return { ok: false, reason: 'INVALID_PAYLOAD' };

    const state = loadState();
    if (!hasOwn(state.roundsMeta, roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

    const round = normalizeRound(state.roundsMeta[roundId], roundId);
    const roundBookingsRaw = getOwnRecord(state.roundBookings, roundId) || {};
    if (!hasOwn(roundBookingsRaw, topicId)) return { ok: false, reason: 'BOOKING_NOT_FOUND' };

    const existing = normalizeBooking(roundBookingsRaw[topicId]);
    if (!existing) return { ok: false, reason: 'BOOKING_NOT_FOUND' };

    state.roundBookings[roundId] = {
      ...roundBookingsRaw,
      [topicId]: mergeBookingUpdate(existing, fields, round.allowNote),
    };

    if (!saveState(state)) return { ok: false, reason: 'STORAGE_ERROR' };

    emitBookings(roundId, state);
    return { ok: true };
  }

  async function cancelBooking(roundId, topicId) {
    const denied = requireAdmin();
    if (denied) return denied;
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };
    if (!isSafeKey(topicId)) return { ok: false, reason: 'INVALID_INPUT' };

    const state = loadState();
    const roundBookingsRaw = getOwnRecord(state.roundBookings, roundId);
    if (!roundBookingsRaw || !hasOwn(roundBookingsRaw, topicId)) return { ok: true };

    const updated = { ...roundBookingsRaw };
    delete updated[topicId];

    if (Object.keys(updated).length === 0) {
      delete state.roundBookings[roundId];
    } else {
      state.roundBookings[roundId] = updated;
    }

    if (!saveState(state)) return { ok: false, reason: 'STORAGE_ERROR' };

    emitBookings(roundId, state);
    return { ok: true };
  }

  async function resetRoundBookings(roundId) {
    const denied = requireAdmin();
    if (denied) return denied;
    if (!isSafeKey(roundId)) return { ok: false, reason: 'INVALID_INPUT' };

    const state = loadState();
    if (!hasOwn(state.roundBookings, roundId)) return { ok: true };

    delete state.roundBookings[roundId];
    if (!saveState(state)) return { ok: false, reason: 'STORAGE_ERROR' };

    emitBookings(roundId, state);
    return { ok: true };
  }

  async function ready() {}

  function dispose() {
    if (disposed) return;
    disposed = true;
    activeSubscribers.clear();
    metaSubscribers.clear();
    bookingSubscribers.clear();
    authSubscribers.clear();
    if (eventTarget) eventTarget.removeEventListener('storage', handleStorageEvent);
  }

  return {
    mode: 'demo',
    ready,
    dispose,
    onAuthChange: subscribeAuth,
    signInAdmin,
    signOutAdmin,
    subscribeActiveRoundId,
    subscribeRoundsMeta,
    subscribeRoundBookings,
    createRound,
    setActiveRound,
    updateRoundMeta,
    deleteRound,
    bookTopic,
    updateBooking,
    cancelBooking,
    resetRoundBookings,
  };
}

// ---------------------------------------------------------------------------
// Live Firebase adapter (lazy dynamic SDK v10.13.1)
// ---------------------------------------------------------------------------

function toPublicUser(user) {
  if (!user) return null;
  return { uid: user.uid, email: user.email || '', isDemo: false };
}

function firebaseErrorText(error) {
  return `${error && error.code ? error.code : ''} ${error && error.message ? error.message : ''}`.toUpperCase();
}

function firebaseFailureReason(error) {
  const text = firebaseErrorText(error);
  if (text.includes('PERMISSION_DENIED')) return 'PERMISSION_DENIED';
  if (text.includes('NETWORK_ERROR') || text.includes('NETWORK') || text.includes('UNAVAILABLE')) return 'NETWORK_ERROR';
  return 'UNKNOWN_ERROR';
}

function authFailureReason(error) {
  const code = String((error && error.code) || '').toLowerCase();

  if (code.includes('invalid-email') || code.includes('missing-email')) return 'INVALID_EMAIL';
  if (code.includes('missing-password')) return 'MISSING_PASSWORD';
  if (
    code.includes('wrong-password') ||
    code.includes('invalid-credential') ||
    code.includes('invalid-login-credentials') ||
    code.includes('user-not-found')
  ) {
    return 'INVALID_CREDENTIALS';
  }
  if (code.includes('too-many-requests')) return 'TOO_MANY_REQUESTS';
  if (code.includes('network')) return 'NETWORK_ERROR';
  if (code.includes('operation-not-allowed') || code.includes('unauthorized')) return 'AUTH_UNAVAILABLE';
  if (code.includes('permission-denied')) return 'PERMISSION_DENIED';
  return 'AUTH_ERROR';
}

function createFirebaseAdapter(config, dependencies = {}) {
  const options = isRecord(dependencies) ? dependencies : {};
  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();

  let firebasePromise = null;
  const cleanups = new Set();

  async function loadFirebase() {
    if (!firebasePromise) {
      firebasePromise = (async () => {
        const [appSdk, authSdk, databaseSdk] = await Promise.all([
          import('https://www.gstatic.com/firebasejs/10.13.1/firebase-app.js'),
          import('https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js'),
          import('https://www.gstatic.com/firebasejs/10.13.1/firebase-database.js'),
        ]);

        const existingApp =
          typeof appSdk.getApps === 'function'
            ? appSdk.getApps().find((app) => app.name === FIREBASE_APP_NAME)
            : null;
        const app = existingApp || appSdk.initializeApp(config, FIREBASE_APP_NAME);
        const auth = authSdk.getAuth(app);
        const database = databaseSdk.getDatabase(app);

        return { appSdk, authSdk, databaseSdk, app, auth, database };
      })().catch((error) => {
        firebasePromise = null;
        throw error;
      });
    }

    return firebasePromise;
  }

  /**
   * Creates a subscription whose unsubscribe function works immediately, even
   * while the Firebase SDK modules are still loading.
   */
  function createLiveSubscription(attach) {
    let active = true;
    let detach = null;
    let unsubscribe;

    loadFirebase()
      .then((sdk) => {
        if (!active) return;
        const result = attach(sdk);
        if (typeof result === 'function') {
          if (active) detach = result;
          else result();
        }
      })
      .catch((error) => {
        if (typeof console !== 'undefined' && typeof console.error === 'function') {
          console.error('Failed to initialize Firebase:', error);
        }
      });

    unsubscribe = () => {
      if (!active) return;
      active = false;
      cleanups.delete(unsubscribe);
      if (typeof detach === 'function') {
        const fn = detach;
        detach = null;
        fn();
      }
    };

    cleanups.add(unsubscribe);
    return unsubscribe;
  }

  // ----- Auth -----

  function onAuthChange(callback) {
    if (typeof callback !== 'function') return () => {};
    return createLiveSubscription(({ authSdk, auth }) =>
      authSdk.onAuthStateChanged(auth, (user) => safeInvoke(callback, toPublicUser(user))),
    );
  }

  async function signInAdmin(email, password) {
    try {
      const { authSdk, auth } = await loadFirebase();
      const cleanEmail = typeof email === 'string' ? email.trim() : '';
      const passwordValue = typeof password === 'string' ? password : '';
      await authSdk.signInWithEmailAndPassword(auth, cleanEmail, passwordValue);
      return { ok: true, user: toPublicUser(auth.currentUser) };
    } catch (error) {
      return { ok: false, reason: authFailureReason(error) };
    }
  }

  async function signOutAdmin() {
    try {
      const { authSdk, auth } = await loadFirebase();
      await authSdk.signOut(auth);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: authFailureReason(error) };
    }
  }

  // ----- Subscriptions -----

  function subscribeActiveRoundId(callback) {
    if (typeof callback !== 'function') return () => {};

    return createLiveSubscription(({ databaseSdk, database }) =>
      databaseSdk.onValue(databaseSdk.ref(database, 'platform/activeRoundId'), (snapshot) => {
        const value = snapshot.exists() ? snapshot.val() : null;
        safeInvoke(callback, normalizeActiveRoundId(value));
      }),
    );
  }

  function subscribeRoundsMeta(callback) {
    if (typeof callback !== 'function') return () => {};

    return createLiveSubscription(({ databaseSdk, database }) =>
      databaseSdk.onValue(databaseSdk.ref(database, 'platform/roundsMeta'), (snapshot) => {
        safeInvoke(callback, normalizeRoundsMeta(snapshot.val()));
      }),
    );
  }

  function subscribeRoundBookings(roundId, callback) {
    if (typeof callback !== 'function') return () => {};

    if (!isSafeKey(roundId)) {
      safeInvoke(callback, {});
      return () => {};
    }

    return createLiveSubscription(({ databaseSdk, database }) =>
      databaseSdk.onValue(databaseSdk.ref(database, `platform/roundBookings/${roundId}`), (snapshot) => {
        safeInvoke(callback, normalizeRoundBookings(snapshot.val()));
      }),
    );
  }

  // ----- Admin round management -----

  async function createRound(roundMeta, setAsActive = false) {
    const prepared = prepareNewRound(roundMeta, now());
    if (!prepared) return { ok: false, reason: 'INVALID_ROUND' };

    try {
      const { databaseSdk, database } = await loadFirebase();
      const roundRef = databaseSdk.ref(database, `platform/roundsMeta/${prepared.id}`);

      const result = await databaseSdk.runTransaction(roundRef, (current) => {
        if (current !== null && current !== undefined) return; // abort: id already exists
        return prepared.round;
      });

      if (!result.committed) return { ok: false, reason: 'ROUND_EXISTS' };

      if (setAsActive === true) {
        try {
          await databaseSdk.set(databaseSdk.ref(database, 'platform/activeRoundId'), prepared.id);
        } catch (error) {
          return { ok: false, reason: firebaseFailureReason(error), roundId: prepared.id };
        }
      }

      return { ok: true, roundId: prepared.id, round: prepared.round };
    } catch (error) {
      return { ok: false, reason: firebaseFailureReason(error) };
    }
  }

  async function setActiveRound(roundId) {
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

    try {
      const { databaseSdk, database } = await loadFirebase();
      const snapshot = await databaseSdk.get(databaseSdk.ref(database, `platform/roundsMeta/${roundId}`));
      if (!snapshot.exists()) return { ok: false, reason: 'ROUND_NOT_FOUND' };

      const round = normalizeRound(snapshot.val(), roundId);
      if (round.archived) return { ok: false, reason: 'ROUND_ARCHIVED' };

      await databaseSdk.set(databaseSdk.ref(database, 'platform/activeRoundId'), roundId);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: firebaseFailureReason(error) };
    }
  }

  async function updateRoundMeta(roundId, patch) {
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

    const cleanPatch = normalizeRoundPatch(patch);
    if (!cleanPatch) return { ok: false, reason: 'INVALID_ROUND' };

    try {
      const { databaseSdk, database } = await loadFirebase();
      const roundRef = databaseSdk.ref(database, `platform/roundsMeta/${roundId}`);
      const snapshot = await databaseSdk.get(roundRef);
      if (!snapshot.exists() || !isRecord(snapshot.val())) return { ok: false, reason: 'ROUND_NOT_FOUND' };
      if (Object.keys(cleanPatch).length === 0) return { ok: true };

      const updated = { ...normalizeRound(snapshot.val(), roundId), ...cleanPatch };
      await databaseSdk.set(roundRef, updated);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: firebaseFailureReason(error) };
    }
  }

  async function deleteRound(roundId) {
    try {
      const { auth, databaseSdk, database } = await loadFirebase();

      // Friendly auth guard first; Firebase rules remain the final authority.
      if (!auth.currentUser) return { ok: false, reason: 'PERMISSION_DENIED' };
      if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };

      const roundRef = databaseSdk.ref(database, `platform/roundsMeta/${roundId}`);
      const snapshot = await databaseSdk.get(roundRef);
      if (!snapshot.exists()) return { ok: false, reason: 'ROUND_NOT_FOUND' };

      // Remove bookings before metadata so a concurrent booking can never be
      // left orphaned under a deleted round.
      await databaseSdk.remove(databaseSdk.ref(database, `platform/roundBookings/${roundId}`));
      await databaseSdk.remove(roundRef);

      // Active-round fallback: only when the deleted round was active.
      const activeRef = databaseSdk.ref(database, 'platform/activeRoundId');
      const activeSnapshot = await databaseSdk.get(activeRef);
      if (activeSnapshot.exists() && normalizeActiveRoundId(activeSnapshot.val()) === roundId) {
        const remainingMetaSnapshot = await databaseSdk.get(databaseSdk.ref(database, 'platform/roundsMeta'));
        const fallbackId = pickFallbackActiveRoundId(remainingMetaSnapshot.val());
        await databaseSdk.runTransaction(activeRef, (current) => {
          if (normalizeActiveRoundId(current) === roundId) return fallbackId;
          return current;
        });
      }

      return { ok: true };
    } catch (error) {
      return { ok: false, reason: firebaseFailureReason(error) };
    }
  }

  // ----- Bookings -----

  async function bookTopic(roundId, topicId, payload, options = {}) {
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };
    if (!isSafeKey(topicId)) return { ok: false, reason: 'INVALID_INPUT' };

    const fields = extractBookingFields(payload, { requireStudents: true, requireBookedAt: true });
    if (!fields) return { ok: false, reason: 'INVALID_PAYLOAD' };

    try {
      const { databaseSdk, database } = await loadFirebase();

      // Friendly pre-checks first; the security rules remain the final authority.
      const metaSnapshot = await databaseSdk.get(databaseSdk.ref(database, `platform/roundsMeta/${roundId}`));
      if (!metaSnapshot.exists()) return { ok: false, reason: 'ROUND_NOT_FOUND' };

      const round = normalizeRound(metaSnapshot.val(), roundId);
      // Admins may add a booking to a locked/archived round through the admin
      // dashboard (`options.adminOverride`); Firebase rules remain authoritative.
      const adminOverride = isRecord(options) && options.adminOverride === true;
      if (!adminOverride) {
        if (round.archived) return { ok: false, reason: 'ROUND_ARCHIVED' };
        if (round.locked) return { ok: false, reason: 'ROUND_LOCKED' };
      }

      const booking = buildBookingFromFields(fields, round.allowNote);
      const topicRef = databaseSdk.ref(database, `platform/roundBookings/${roundId}/${topicId}`);

      try {
        const result = await databaseSdk.runTransaction(topicRef, (current) => {
          if (current !== null && current !== undefined) return; // abort: slot is taken
          return booking;
        });

        if (!result.committed) return { ok: false, reason: 'SLOT_TAKEN' };
        return { ok: true };
      } catch (error) {
        // If the round was locked/archived between the pre-check and commit,
        // Firebase rejects the write with PERMISSION_DENIED.
        return { ok: false, reason: firebaseFailureReason(error) };
      }
    } catch (error) {
      return { ok: false, reason: firebaseFailureReason(error) };
    }
  }

  async function updateBooking(roundId, topicId, payload) {
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };
    if (!isSafeKey(topicId)) return { ok: false, reason: 'INVALID_INPUT' };

    const fields = extractBookingFields(payload);
    if (!fields) return { ok: false, reason: 'INVALID_PAYLOAD' };

    try {
      const { databaseSdk, database } = await loadFirebase();
      const metaSnapshot = await databaseSdk.get(databaseSdk.ref(database, `platform/roundsMeta/${roundId}`));
      if (!metaSnapshot.exists()) return { ok: false, reason: 'ROUND_NOT_FOUND' };

      const round = normalizeRound(metaSnapshot.val(), roundId);
      const topicRef = databaseSdk.ref(database, `platform/roundBookings/${roundId}/${topicId}`);
      const bookingSnapshot = await databaseSdk.get(topicRef);
      const existing = bookingSnapshot.exists() ? normalizeBooking(bookingSnapshot.val()) : null;
      if (!existing) return { ok: false, reason: 'BOOKING_NOT_FOUND' };

      await databaseSdk.set(topicRef, mergeBookingUpdate(existing, fields, round.allowNote));
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: firebaseFailureReason(error) };
    }
  }

  async function cancelBooking(roundId, topicId) {
    if (!isSafeKey(roundId)) return { ok: false, reason: 'ROUND_NOT_FOUND' };
    if (!isSafeKey(topicId)) return { ok: false, reason: 'INVALID_INPUT' };

    try {
      const { databaseSdk, database } = await loadFirebase();
      await databaseSdk.remove(databaseSdk.ref(database, `platform/roundBookings/${roundId}/${topicId}`));
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: firebaseFailureReason(error) };
    }
  }

  async function resetRoundBookings(roundId) {
    if (!isSafeKey(roundId)) return { ok: false, reason: 'INVALID_INPUT' };

    try {
      const { databaseSdk, database } = await loadFirebase();
      await databaseSdk.remove(databaseSdk.ref(database, `platform/roundBookings/${roundId}`));
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: firebaseFailureReason(error) };
    }
  }

  async function ready() {
    await loadFirebase();
  }

  function dispose() {
    for (const cleanup of [...cleanups]) {
      try {
        cleanup();
      } catch (error) {
        // Ignore cleanup failures while disposing.
      }
    }
    cleanups.clear();
  }

  return {
    mode: 'firebase',
    ready,
    dispose,
    onAuthChange,
    signInAdmin,
    signOutAdmin,
    subscribeActiveRoundId,
    subscribeRoundsMeta,
    subscribeRoundBookings,
    createRound,
    setActiveRound,
    updateRoundMeta,
    deleteRound,
    bookTopic,
    updateBooking,
    cancelBooking,
    resetRoundBookings,
  };
}

/**
 * Creates the unified storage adapter.
 *
 * Live Firebase mode is used only when BOTH `apiKey` and `databaseURL` are
 * non-empty; otherwise the LocalStorage Demo adapter is activated.
 *
 * @param {object} firebaseConfig Public Firebase web config (or {} for demo).
 * @param {object} [dependencies] Optional overrides for the Demo adapter
 *   (storage, eventTarget, now, dataKey, adminKey) — mainly for tests.
 * @returns {object} Storage adapter with the shared interface.
 */
export function createStorageService(firebaseConfig, dependencies = {}) {
  const config = isRecord(firebaseConfig) ? firebaseConfig : {};
  const deps = isRecord(dependencies) ? dependencies : {};

  if (isLiveConfig(config)) return createFirebaseAdapter(config, deps);
  return createDemoAdapter(deps);
}