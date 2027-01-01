/**
 * Pure, DOM-free utility functions shared by the UI, the data layer and tests.
 */

const ARABIC_INDIC_DIGITS = '0-9\u0660-\u0669\u06F0-\u06F9';

// Numbering markers such as "1.", "12 -", "3)", "(4)", "[5]", "١." and "10.AutoCAD".
const LEADING_NUMBER = new RegExp(
  `^[\\(\\[]?[${ARABIC_INDIC_DIGITS}]+\\s*[\\)\\.\\]:\\-\\u2013\\u2014]\\s*`,
);

// Bullet markers such as "•", "*", "-", "–" and "—" (with or without a following space).
const LEADING_BULLET = /^[•●▪▫◦‣*·\-–—]+\s*/u;

/**
 * Converts string/number/boolean input to text and everything else to ''.
 * @param {unknown} value
 * @returns {string}
 */
function toText(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/**
 * Normalizes Arabic/Latin text for reliable comparisons and searching:
 * collapses whitespace, unifies alef forms, alef maqsura and ta marbuta,
 * and lowercases Latin letters.
 * @param {unknown} text
 * @returns {string}
 */
export function normalizeArabic(text) {
  return toText(text)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

/**
 * Trims a name and collapses all internal whitespace to single spaces.
 * @param {unknown} text
 * @returns {string}
 */
export function cleanName(text) {
  return toText(text).replace(/\s+/g, ' ').trim();
}

/**
 * A full name must contain at least two words and at least five characters.
 * @param {unknown} name
 * @returns {boolean}
 */
export function isValidFullName(name) {
  const cleaned = cleanName(name);
  if (cleaned.length < 5) return false;
  return cleaned.split(' ').filter(Boolean).length >= 2;
}

/**
 * Parses a messy bulk-pasted list of topics (one per line).
 * Removes blank lines and leading numbering/bullet markers while preserving
 * the actual title text (including internal numbers and Latin terms like 3D).
 * @param {unknown} rawText
 * @returns {string[]}
 */
export function parseBulkTopics(rawText) {
  if (typeof rawText !== 'string' || rawText.trim() === '') return [];

  const topics = [];

  for (const rawLine of rawText.split(/\r\n|\r|\n/)) {
    let line = rawLine.replace(/\s+/g, ' ').trim();

    while (line) {
      const marker = LEADING_NUMBER.exec(line) || LEADING_BULLET.exec(line);
      if (!marker || marker[0].length === 0) break;
      line = line.slice(marker[0].length).trim();
    }

    if (line) topics.push(line);
  }

  return topics;
}

/**
 * Validates a booking payload against team size, name quality, duplicate
 * students and note policy rules.
 *
 * @param {object} input
 * @param {unknown[]} input.students Raw student names.
 * @param {unknown} [input.note] Optional section/note text.
 * @param {number} input.teamSize Required number of students (1..6).
 * @param {boolean} [input.allowNote] Whether notes are enabled for the round.
 * @param {boolean} [input.noteRequired] Whether a note is mandatory when enabled.
 * @param {Record<string, { students?: unknown[] }>} [input.existingBookings]
 *   Bookings keyed by topicId for the current round.
 * @param {string|null} [input.editingTopicId] Topic currently being edited;
 *   excluded from the cross-booking duplicate check.
 * @returns {{ valid: boolean, error: string | null }}
 */
export function validateBookingPayload({
  students,
  note,
  teamSize,
  allowNote = false,
  noteRequired = false,
  existingBookings = {},
  editingTopicId = null,
} = {}) {
  if (!Number.isInteger(teamSize) || teamSize < 1 || teamSize > 6) {
    return { valid: false, error: 'حجم الفريق غير صالح.' };
  }

  if (!Array.isArray(students)) {
    return { valid: false, error: 'قائمة الطلاب غير صالحة.' };
  }

  if (students.length !== teamSize) {
    return {
      valid: false,
      error: `عدد أسماء الطلاب (${students.length}) لا يطابق حجم الفريق (${teamSize}).`,
    };
  }

  const cleanedNames = [];

  for (let i = 0; i < students.length; i += 1) {
    const name = cleanName(students[i]);
    if (!isValidFullName(name)) {
      return {
        valid: false,
        error: `اسم الطالب رقم ${i + 1} غير صالح: يجب إدخال اسمين على الأقل (5 أحرف أو أكثر).`,
      };
    }
    cleanedNames.push(name);
  }

  // Duplicate detection inside the submitted team, using normalized keys.
  const submittedByKey = new Map();
  for (const name of cleanedNames) {
    const key = normalizeArabic(name);
    if (submittedByKey.has(key)) {
      return {
        valid: false,
        error: `لا يمكن تكرار اسم الطالب «${name}» في نفس الحجز.`,
      };
    }
    submittedByKey.set(key, name);
  }

  // Duplicate detection against other bookings in the same round.
  const existing =
    existingBookings && typeof existingBookings === 'object' && !Array.isArray(existingBookings)
      ? existingBookings
      : {};

  for (const [topicId, booking] of Object.entries(existing)) {
    if (editingTopicId != null && String(topicId) === String(editingTopicId)) continue;
    if (!booking || !Array.isArray(booking.students)) continue;

    for (const existingName of booking.students) {
      const key = normalizeArabic(cleanName(existingName));
      if (key && submittedByKey.has(key)) {
        return {
          valid: false,
          error: `الطالب «${submittedByKey.get(key)}» محجوز مسبقًا في موضوع آخر.`,
        };
      }
    }
  }

  const cleanedNote = cleanName(note);

  if (!allowNote) {
    if (cleanedNote) {
      return { valid: false, error: 'لا يُسمح بإضافة ملاحظة لهذه الجولة.' };
    }
  } else if (noteRequired && !cleanedNote) {
    return { valid: false, error: 'الملاحظة / الشعبة مطلوبة.' };
  }

  return { valid: true, error: null };
}

/**
 * Formats an ISO timestamp in local time using Latin digits: DD/MM/YYYY HH:mm.
 * Returns '' for missing or invalid input.
 * @param {unknown} iso
 * @returns {string}
 */
export function formatTimeLatin(iso) {
  let date;

  if (iso instanceof Date) {
    date = iso;
  } else if (typeof iso === 'string' && iso.trim() !== '') {
    date = new Date(iso);
  } else {
    return '';
  }

  if (Number.isNaN(date.getTime())) return '';

  const pad = (value) => String(value).padStart(2, '0');

  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${String(date.getFullYear()).padStart(4, '0')} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Returns the zero-based topics array index as the RTDB topic ID (topic_1, topic_2, ...).
 * @param {number} index
 * @returns {string}
 */
export function topicIdForIndex(index) {
  return `topic_${Number(index) + 1}`;
}