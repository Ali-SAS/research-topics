import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeArabic,
  cleanName,
  isValidFullName,
  parseBulkTopics,
  validateBookingPayload,
  formatTimeLatin,
  topicIdForIndex,
} from '../js/utils.js';
import { UNIVERSITY_INFO, FIREBASE } from '../js/config.js';

const VALID = Object.freeze({ valid: true, error: null });

test('config.js exposes Arabic university metadata and an empty placeholder FIREBASE config', () => {
  assert.ok(UNIVERSITY_INFO.university.trim().length > 0);
  assert.match(UNIVERSITY_INFO.university, /[\u0600-\u06FF]/);
  assert.ok(UNIVERSITY_INFO.college.trim().length > 0);
  assert.match(UNIVERSITY_INFO.college, /[\u0600-\u06FF]/);
  assert.equal(UNIVERSITY_INFO.department, 'قسم هندسة تقنيات الحاسوب');
  assert.ok(UNIVERSITY_INFO.academicYear.length > 0);
  assert.ok(UNIVERSITY_INFO.reportTitle.length > 0);

  assert.deepEqual(Object.keys(FIREBASE).sort(), [
    'apiKey',
    'appId',
    'authDomain',
    'databaseURL',
    'messagingSenderId',
    'projectId',
    'storageBucket',
  ]);
  for (const [key, value] of Object.entries(FIREBASE)) {
    assert.equal(value, '', `${key} must start empty`);
  }

  assert.ok(Object.isFrozen(UNIVERSITY_INFO));
  assert.ok(Object.isFrozen(FIREBASE));
});

test('normalizeArabic collapses whitespace and unifies Arabic letter variants', () => {
  assert.equal(normalizeArabic('  أحمد   علي  '), 'احمد علي');
  assert.equal(normalizeArabic('إبراهيم وآدم وأمل آمنة'), 'ابراهيم وادم وامل امنه');
  assert.equal(normalizeArabic('مصطفى في الجامعة'), 'مصطفي في الجامعه');
  assert.equal(normalizeArabic('أإآ ى ة'), 'ااا ي ه');
});

test('normalizeArabic lowercases Latin text, collapses all whitespace and is defensive', () => {
  assert.equal(normalizeArabic('AutoCAD\tو\nCivil   3D'), 'autocad و civil 3d');
  assert.equal(normalizeArabic('  Ali   HASSAN  '), 'ali hassan');
  assert.equal(normalizeArabic(''), '');
  assert.equal(normalizeArabic(null), '');
  assert.equal(normalizeArabic(undefined), '');
  assert.equal(normalizeArabic({}), '');
  assert.equal(normalizeArabic(2026), '2026');
});

test('cleanName trims and collapses whitespace without changing Arabic letters', () => {
  assert.equal(cleanName('  أحمد\t\n علي  '), 'أحمد علي');
  assert.equal(cleanName('Ali   Hassan'), 'Ali Hassan');
  assert.equal(cleanName('   '), '');
  assert.equal(cleanName(null), '');
  assert.equal(cleanName(undefined), '');
  assert.equal(cleanName({}), '');
});

test('isValidFullName requires at least two words and at least five characters', () => {
  assert.equal(isValidFullName('أحمد علي'), true);
  assert.equal(isValidFullName('  أحمد   علي  '), true);
  assert.equal(isValidFullName('محمد أحمد علي'), true);
  assert.equal(isValidFullName('Ali Hassan'), true);
  assert.equal(isValidFullName('Ali K'), true);

  assert.equal(isValidFullName('محمد'), false);
  assert.equal(isValidFullName('أحمد'), false);
  assert.equal(isValidFullName('أحمدعلي'), false);
  assert.equal(isValidFullName('Ali'), false);
  assert.equal(isValidFullName('A B'), false);
  assert.equal(isValidFullName('أ ب'), false);
  assert.equal(isValidFullName(''), false);
  assert.equal(isValidFullName('     '), false);
  assert.equal(isValidFullName(null), false);
  assert.equal(isValidFullName(undefined), false);
});

test('parseBulkTopics strips numbering, Arabic-Indic numbers and bullets while preserving titles', () => {
  const raw = [
    '1. مقدمة في الذكاء الاصطناعي',
    '2- تعلم الآلة',
    '3) الشبكات العصبية',
    '(4) قواعد البيانات',
    '[5] أنظمة التشغيل',
    '• أمن المعلومات',
    '* تطبيقات الويب',
    '- صيانة الحاسوب',
    '– شبكات الحاسوب',
    '١. مقدمة عربية',
    '١٢ -   نظام التشغيل',
    '10.AutoCAD',
    '11. التكامل بين AutoCAD و Civil 3D',
    '٣-  تصميم واجهات المستخدم',
    '10 . AutoCAD 2026',
    '',
    '   \t  ',
    '3D Printing Applications',
    'Topic 10 - Internal Dash',
    '5. أفضل 10 أدوات - دليل 2026',
    '1. 3D Printing',
    '• 1. عنوان مركب',
    '•مقدمة بدون فراغ',
    '*ملاحظة بدون فراغ',
    '  عنوان   داخلي   بمسافات  ',
    '**',
    '•',
    '1.',
    '12 -',
    '١.',
  ].join('\r\n');

  assert.deepEqual(parseBulkTopics(raw), [
    'مقدمة في الذكاء الاصطناعي',
    'تعلم الآلة',
    'الشبكات العصبية',
    'قواعد البيانات',
    'أنظمة التشغيل',
    'أمن المعلومات',
    'تطبيقات الويب',
    'صيانة الحاسوب',
    'شبكات الحاسوب',
    'مقدمة عربية',
    'نظام التشغيل',
    'AutoCAD',
    'التكامل بين AutoCAD و Civil 3D',
    'تصميم واجهات المستخدم',
    'AutoCAD 2026',
    '3D Printing Applications',
    'Topic 10 - Internal Dash',
    'أفضل 10 أدوات - دليل 2026',
    '3D Printing',
    'عنوان مركب',
    'مقدمة بدون فراغ',
    'ملاحظة بدون فراغ',
    'عنوان داخلي بمسافات',
  ]);
});

test('parseBulkTopics handles LF/CR line endings, empty input and keeps duplicates', () => {
  assert.deepEqual(parseBulkTopics('1. أولاً\n2. ثانياً\n3. ثالثاً'), ['أولاً', 'ثانياً', 'ثالثاً']);
  assert.deepEqual(parseBulkTopics('1. أولاً\r2. ثانياً'), ['أولاً', 'ثانياً']);
  assert.deepEqual(parseBulkTopics('1. مكرر\n2. مكرر'), ['مكرر', 'مكرر']);
  assert.deepEqual(parseBulkTopics(''), []);
  assert.deepEqual(parseBulkTopics('   \n\t\n  '), []);
  assert.deepEqual(parseBulkTopics(null), []);
  assert.deepEqual(parseBulkTopics(undefined), []);
  assert.deepEqual(parseBulkTopics(123), []);
});

test('parseBulkTopics keeps numbers that are part of the title intact', () => {
  assert.deepEqual(
    parseBulkTopics('3D Modeling\nAutoCAD 2026 - Level 2\nTopic 3D Printing\n- 3D Scanning'),
    ['3D Modeling', 'AutoCAD 2026 - Level 2', 'Topic 3D Printing', '3D Scanning'],
  );
  assert.deepEqual(
    parseBulkTopics('11. التكامل بين AutoCAD و Civil 3D\n10.AutoCAD'),
    ['التكامل بين AutoCAD و Civil 3D', 'AutoCAD'],
  );
});

test('validateBookingPayload accepts valid bookings', () => {
  assert.deepEqual(
    validateBookingPayload({
      students: ['أحمد علي'],
      teamSize: 1,
      allowNote: false,
      noteRequired: false,
      existingBookings: {},
      note: '',
    }),
    VALID,
  );

  assert.deepEqual(
    validateBookingPayload({
      students: ['  أحمد   علي ', 'سارة محمد', 'ليث حسن'],
      teamSize: 3,
      allowNote: true,
      noteRequired: true,
      note: 'شعبة أ',
      existingBookings: {
        topic_1: { students: ['زيد أحمد', 'منى علي', 'حسن كريم'], bookedAt: '2026-12-31T18:05:00.000Z' },
      },
    }),
    VALID,
  );

  assert.deepEqual(
    validateBookingPayload({
      students: ['أحمد علي', 'سارة محمد', 'ليث حسن', 'زيد أحمد', 'منى علي', 'حسن كريم'],
      teamSize: 6,
      allowNote: true,
      noteRequired: false,
      note: '',
      existingBookings: {},
    }),
    VALID,
  );
});

test('validateBookingPayload rejects invalid team sizes', () => {
  for (const teamSize of [0, 7, -1, 1.5, '1', null, undefined, Number.NaN]) {
    assert.deepEqual(
      validateBookingPayload({ students: ['أحمد علي'], teamSize }),
      { valid: false, error: 'حجم الفريق غير صالح.' },
    );
  }
  assert.deepEqual(validateBookingPayload(), { valid: false, error: 'حجم الفريق غير صالح.' });
});

test('validateBookingPayload rejects a non-array or mismatched student list', () => {
  assert.deepEqual(
    validateBookingPayload({ students: null, teamSize: 1 }),
    { valid: false, error: 'قائمة الطلاب غير صالحة.' },
  );
  assert.deepEqual(
    validateBookingPayload({ students: 'أحمد علي', teamSize: 1 }),
    { valid: false, error: 'قائمة الطلاب غير صالحة.' },
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي'], teamSize: 2 }),
    { valid: false, error: 'عدد أسماء الطلاب (1) لا يطابق حجم الفريق (2).' },
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي', 'سارة محمد'], teamSize: 1 }),
    { valid: false, error: 'عدد أسماء الطلاب (2) لا يطابق حجم الفريق (1).' },
  );
});

test('validateBookingPayload rejects short or single-word student names', () => {
  assert.deepEqual(
    validateBookingPayload({ students: ['محمد'], teamSize: 1 }),
    {
      valid: false,
      error: 'اسم الطالب رقم 1 غير صالح: يجب إدخال اسمين على الأقل (5 أحرف أو أكثر).',
    },
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي', '   '], teamSize: 2 }),
    {
      valid: false,
      error: 'اسم الطالب رقم 2 غير صالح: يجب إدخال اسمين على الأقل (5 أحرف أو أكثر).',
    },
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['A B', 'أحمد علي'], teamSize: 2 }),
    {
      valid: false,
      error: 'اسم الطالب رقم 1 غير صالح: يجب إدخال اسمين على الأقل (5 أحرف أو أكثر).',
    },
  );
});

test('validateBookingPayload rejects duplicate students inside the same team after normalization', () => {
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي', 'احمد علي'], teamSize: 2 }),
    { valid: false, error: 'لا يمكن تكرار اسم الطالب «احمد علي» في نفس الحجز.' },
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['فاطمة علي', 'فاطمه على'], teamSize: 2 }),
    { valid: false, error: 'لا يمكن تكرار اسم الطالب «فاطمه على» في نفس الحجز.' },
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['Ali Hassan', 'ali   hassan'], teamSize: 2 }),
    { valid: false, error: 'لا يمكن تكرار اسم الطالب «ali hassan» في نفس الحجز.' },
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['سارة محمد', 'سارة  محمد'], teamSize: 2 }),
    { valid: false, error: 'لا يمكن تكرار اسم الطالب «سارة محمد» في نفس الحجز.' },
  );
});

test('validateBookingPayload rejects a student already booked in another topic', () => {
  const existingBookings = {
    topic_1: { students: ['سارة محمد', 'علي حسن'], note: '', bookedAt: '2026-12-31T18:05:00.000Z' },
    topic_2: { students: ['زيد أحمد'], note: '', bookedAt: '2026-12-31T18:06:00.000Z' },
  };

  assert.deepEqual(
    validateBookingPayload({ students: ['زيد احمد'], teamSize: 1, existingBookings }),
    { valid: false, error: 'الطالب «زيد احمد» محجوز مسبقًا في موضوع آخر.' },
  );

  const normalizedExisting = {
    topic_1: { students: ['فاطمة علي'] },
  };
  assert.deepEqual(
    validateBookingPayload({ students: ['فاطمه على'], teamSize: 1, existingBookings: normalizedExisting }),
    { valid: false, error: 'الطالب «فاطمه على» محجوز مسبقًا في موضوع آخر.' },
  );

  assert.deepEqual(
    validateBookingPayload({ students: ['علي حسن'], teamSize: 1, existingBookings }),
    { valid: false, error: 'الطالب «علي حسن» محجوز مسبقًا في موضوع آخر.' },
  );
});

test('validateBookingPayload excludes editingTopicId from the cross-booking check only', () => {
  const existingBookings = {
    topic_1: { students: ['سارة محمد', 'علي حسن'] },
    topic_2: { students: ['زيد أحمد'] },
  };

  assert.deepEqual(
    validateBookingPayload({
      students: ['علي حسن', 'سارة محمد'],
      teamSize: 2,
      existingBookings,
      editingTopicId: 'topic_1',
    }),
    VALID,
  );

  assert.deepEqual(
    validateBookingPayload({
      students: ['علي حسن'],
      teamSize: 1,
      existingBookings,
      editingTopicId: 'topic_2',
    }),
    { valid: false, error: 'الطالب «علي حسن» محجوز مسبقًا في موضوع آخر.' },
  );

  const duplicatedAcrossTopics = {
    topic_1: { students: ['سارة محمد'] },
    topic_2: { students: ['سارة محمد'] },
  };
  assert.deepEqual(
    validateBookingPayload({
      students: ['سارة محمد'],
      teamSize: 1,
      existingBookings: duplicatedAcrossTopics,
      editingTopicId: 'topic_1',
    }),
    { valid: false, error: 'الطالب «سارة محمد» محجوز مسبقًا في موضوع آخر.' },
  );

  // Editing a slot does not allow two identical names inside the edited team.
  assert.deepEqual(
    validateBookingPayload({
      students: ['سارة محمد', 'ساره محمد'],
      teamSize: 2,
      existingBookings,
      editingTopicId: 'topic_1',
    }),
    { valid: false, error: 'لا يمكن تكرار اسم الطالب «ساره محمد» في نفس الحجز.' },
  );
});

test('validateBookingPayload tolerates malformed existingBookings containers', () => {
  const malformedContainers = [
    null,
    undefined,
    {},
    [],
    { topic_1: null },
    { topic_1: 'bad' },
    { topic_1: {} },
    { topic_1: { students: 'not-an-array' } },
    { topic_1: { students: [null, 42] } },
  ];

  for (const existingBookings of malformedContainers) {
    assert.deepEqual(
      validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, existingBookings }),
      VALID,
    );
  }
});

test('validateBookingPayload enforces allowNote and noteRequired rules', () => {
  const noteNotAllowed = { valid: false, error: 'لا يُسمح بإضافة ملاحظة لهذه الجولة.' };
  const noteRequired = { valid: false, error: 'الملاحظة / الشعبة مطلوبة.' };

  assert.deepEqual(validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, note: 'شعبة أ' }), noteNotAllowed);
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, allowNote: false, note: 'شعبة أ' }),
    noteNotAllowed,
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, allowNote: false, note: '   ' }),
    VALID,
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, allowNote: false, noteRequired: true, note: '' }),
    VALID,
  );

  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, allowNote: true, note: '', noteRequired: false }),
    VALID,
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, allowNote: true, note: undefined, noteRequired: false }),
    VALID,
  );
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, allowNote: true, noteRequired: false, note: 'شعبة أ' }),
    VALID,
  );

  for (const note of ['', '   ', undefined, null]) {
    assert.deepEqual(
      validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, allowNote: true, noteRequired: true, note }),
      noteRequired,
    );
  }
  assert.deepEqual(
    validateBookingPayload({ students: ['أحمد علي'], teamSize: 1, allowNote: true, noteRequired: true, note: '  شعبة   أ ' }),
    VALID,
  );
});

test('validateBookingPayload does not mutate its inputs', () => {
  const students = ['  أحمد   علي '];
  const existingBookings = { topic_1: { students: ['سارة محمد'] } };

  validateBookingPayload({ students, teamSize: 1, existingBookings, note: '  ملاحظة  ' });

  assert.deepEqual(students, ['  أحمد   علي ']);
  assert.deepEqual(existingBookings, { topic_1: { students: ['سارة محمد'] } });
});

test('formatTimeLatin formats local time as DD/MM/YYYY HH:mm with Latin digits', () => {
  const first = formatTimeLatin(new Date(2026, 11, 31, 18, 5, 59).toISOString());
  assert.equal(first, '31/12/2026 18:05');
  assert.doesNotMatch(first, /[٠-٩۰-۹]/);

  assert.equal(formatTimeLatin(new Date(2026, 0, 5, 7, 9, 0).toISOString()), '05/01/2026 07:09');
  assert.equal(formatTimeLatin(new Date(2025, 5, 1, 0, 0, 0).toISOString()), '01/06/2025 00:00');
  assert.equal(formatTimeLatin(new Date(2026, 11, 31, 18, 5)), '31/12/2026 18:05');
});

test('formatTimeLatin returns an empty string for missing or invalid timestamps', () => {
  for (const value of ['', '   ', null, undefined, 'not-a-date', '2026-13-45', '2026-13-45T10:00:00Z', 12345, {}, new Date('invalid')]) {
    assert.equal(formatTimeLatin(value), '');
  }
});

test('topicIdForIndex maps zero-based topic indexes to 1-based RTDB IDs', () => {
  assert.equal(topicIdForIndex(0), 'topic_1');
  assert.equal(topicIdForIndex(1), 'topic_2');
  assert.equal(topicIdForIndex(11), 'topic_12');
});