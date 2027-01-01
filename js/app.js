/**
 * Research & Report Booking Portal — application controller.
 *
 * All dynamic DOM is created with document.createElement / textContent only.
 * Native alert(), confirm() and prompt() are never used; the portal provides
 * custom modals, a confirm dialog, and toast notifications instead.
 */

import { UNIVERSITY_INFO, FIREBASE } from './config.js';
import {
  normalizeArabic,
  cleanName,
  parseBulkTopics,
  validateBookingPayload,
  formatTimeLatin,
  topicIdForIndex,
} from './utils.js';
import { generateExcelBlob } from './excel.js';
import { createStorageService } from './firebase-service.js';

// ---------------------------------------------------------------------------
// Constants, state and element lookup
// ---------------------------------------------------------------------------

const LOCAL_KEYS = Object.freeze({
  theme: 'rp_theme',
  viewMode: 'rp_view_mode',
  myBookings: 'rp_my_bookings',
});

const MODAL_IDS = ['bookingModal', 'receiptModal', 'loginModal', 'newRoundModal', 'confirmModal'];

const ELEMENT_IDS = [
  'appLoading',
  'modeBadge',
  'themeToggle',
  'themeIcon',
  'themeLabel',
  'authBtn',
  'authStatus',
  'myBookingBanner',
  'myBookingText',
  'myBookingViewBtn',
  'lockBanner',
  'lockBannerIcon',
  'lockBannerText',
  'appErrorBanner',
  'appErrorText',
  'retryInitBtn',
  'roundInfoSection',
  'roundTitle',
  'roundCourse',
  'roundPolicy',
  'roundBadges',
  'roundSwitcher',
  'statTotal',
  'statBooked',
  'statAvailable',
  'statPercent',
  'progressBar',
  'progressFill',
  'progressText',
  'adminToolbar',
  'adminToolbarRoundLabel',
  'adminNewRoundBtn',
  'adminLockBtn',
  'adminArchiveBtn',
  'adminSetActiveBtn',
  'adminExportBtn',
  'adminPrintBtn',
  'adminCopyListBtn',
  'adminResetBtn',
  'adminDeleteRoundBtn',
  'adminSignOutBtn',
  'emptyState',
  'emptyStateIcon',
  'emptyStateTitle',
  'emptyStateText',
  'bookingsSection',
  'viewToggleCards',
  'viewToggleTable',
  'searchInput',
  'searchClearBtn',
  'filterAll',
  'filterAvailable',
  'filterBooked',
  'filterAllCount',
  'filterAvailableCount',
  'filterBookedCount',
  'resultsCount',
  'bookingsContainer',
  'cardsGrid',
  'tableWrap',
  'bookingsTable',
  'bookingsTableHead',
  'bookingsTableBody',
  'noResults',
  'clearFiltersBtn',
  'printArea',
  'printExportDate',
  'printRoundTitle',
  'printCourse',
  'printRoundState',
  'printStatTotal',
  'printStatBooked',
  'printStatAvailable',
  'printStatPercent',
  'printTable',
  'printTableHead',
  'printTableBody',
  'printEmptyNote',
  'bookingModal',
  'bookingModalTitle',
  'bookingModalClose',
  'bookingFormStep',
  'bookingTopicTitle',
  'bookingTopicMeta',
  'bookingForm',
  'studentInputsHint',
  'studentInputs',
  'bookingNoteGroup',
  'bookingNoteLabel',
  'bookingNoteInput',
  'bookingNoteHint',
  'bookingFormError',
  'bookingCancelBtn',
  'bookingReviewBtn',
  'bookingReviewStep',
  'reviewTopicTitle',
  'reviewStudentsList',
  'reviewNoteRow',
  'reviewNoteLabel',
  'reviewNoteText',
  'bookingReviewError',
  'bookingEditBtn',
  'bookingConfirmBtn',
  'receiptModal',
  'receiptModalTitle',
  'receiptModalClose',
  'receiptRound',
  'receiptTopic',
  'receiptStudents',
  'receiptNoteRow',
  'receiptNote',
  'receiptTime',
  'receiptRef',
  'receiptCopyStatus',
  'copyReceiptBtn',
  'receiptCloseBtn',
  'loginModal',
  'loginModalTitle',
  'loginModalClose',
  'demoLoginNote',
  'loginForm',
  'loginEmail',
  'loginPassword',
  'loginError',
  'loginCancelBtn',
  'loginSubmitBtn',
  'newRoundModal',
  'newRoundModalTitle',
  'newRoundModalClose',
  'newRoundForm',
  'newRoundTitle',
  'newRoundCourse',
  'newRoundTeamSize',
  'newRoundAllowNote',
  'newRoundNoteRequired',
  'newRoundSetActive',
  'newRoundTopicsInput',
  'bulkPreviewCount',
  'bulkPreviewList',
  'bulkPreviewEmpty',
  'newRoundError',
  'newRoundCancelBtn',
  'newRoundSubmitBtn',
  'confirmModal',
  'confirmModalTitle',
  'confirmModalClose',
  'confirmModalMessage',
  'confirmCancelBtn',
  'confirmAcceptBtn',
  'toastRegion',
];

const els = {};

const state = {
  storage: null,
  mode: 'demo',
  initialized: false,
  initializing: false,
  user: null,
  activeRoundId: null,
  activeLoaded: false,
  roundsMeta: {},
  viewedRoundId: null,
  followActive: true,
  bookings: {},
  bookingsLoaded: false,
  bookingsRoundId: null,
  subscriptions: { auth: null, active: null, meta: null, bookings: null },
  theme: 'light',
  viewMode: 'cards',
  search: '',
  filter: 'all',
  myBookings: {},
  // Booking modal transient state.
  bookingRoundId: null,
  bookingTopicId: null,
  bookingEditing: false,
  bookingStep: 'form',
  bookingSubmitting: false,
  pendingBooking: null,
  // Other transient state.
  loginSubmitting: false,
  newRoundSubmitting: false,
  confirmResolver: null,
  lastReceipt: null,
};

const TOAST_ICONS = Object.freeze({
  success: '✅',
  error: '⚠️',
  warning: '🔔',
  info: 'ℹ️',
});

const REASON_MESSAGES = Object.freeze({
  SLOT_TAKEN: 'عذرًا، تم حجز هذا الموضوع للتو من قبل فريق آخر. يرجى اختيار موضوع آخر.',
  ROUND_LOCKED: 'هذه الجولة مقفلة حاليًا، والحجز متوقف مؤقتًا حتى يفتحها المشرف.',
  ROUND_ARCHIVED: 'هذه الجولة مؤرشفة للاطلاع فقط، ولا يمكن إضافة حجوزات جديدة عليها.',
  ROUND_NOT_FOUND: 'لم تعد هذه الجولة موجودة. يرجى تحديث الصفحة واختيار جولة أخرى.',
  ROUND_NOT_ACTIVE: 'هذه الجولة ليست الجولة النشطة حاليًا؛ يمكنك تصفحها فقط.',
  PERMISSION_DENIED: 'ليست لديك صلاحية لتنفيذ هذا الإجراء، أو أن الجولة أصبحت مقفلة/مؤرشفة.',
  INVALID_PAYLOAD: 'بيانات الحجز غير مكتملة أو غير صالحة. يرجى التحقق من الأسماء والملاحظة.',
  INVALID_INPUT: 'بعض البيانات المُدخلة غير صالحة. يرجى المحاولة مرة أخرى.',
  INVALID_ROUND: 'بيانات الجولة غير مكتملة أو غير صالحة. يرجى التحقق من العنوان والمادة وحجم الفريق والمواضيع.',
  ROUND_EXISTS: 'توجد جولة أخرى بالمعرّف نفسه. يرجى المحاولة مرة أخرى.',
  BOOKING_NOT_FOUND: 'لم يعد هذا الحجز موجودًا؛ ربما تم إلغاؤه أو إعادة تعيين حجوزات الجولة.',
  NETWORK_ERROR: 'تعذر الاتصال بالخادم. تحقق من اتصالك بالإنترنت ثم حاول مرة أخرى.',
  STORAGE_ERROR: 'تعذر حفظ البيانات على هذا المتصفح. تحقق من المساحة المتاحة وإعدادات الخصوصية.',
  INVALID_EMAIL: 'صيغة البريد الإلكتروني غير صحيحة.',
  MISSING_PASSWORD: 'يرجى إدخال كلمة المرور.',
  INVALID_CREDENTIALS: 'بيانات الدخول غير صحيحة. تحقق من البريد الإلكتروني وكلمة المرور.',
  TOO_MANY_REQUESTS: 'محاولات دخول كثيرة جدًا. يرجى الانتظار قليلًا ثم إعادة المحاولة.',
  AUTH_UNAVAILABLE: 'تسجيل دخول المشرف غير مفعّل حاليًا في مشروع Firebase.',
  AUTH_ERROR: 'تعذر تسجيل الدخول. يرجى المحاولة مرة أخرى.',
  UNKNOWN_ERROR: 'حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى.',
});

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function reasonMessage(reason) {
  if (typeof reason === 'string' && hasOwn(REASON_MESSAGES, reason)) return REASON_MESSAGES[reason];
  return 'حدث خطأ غير متوقع أثناء تنفيذ العملية. يرجى المحاولة مرة أخرى.';
}

function safeGetLocal(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    return null;
  }
}

function safeSetLocal(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (error) {
    return false;
  }
}

function toArabicDigits(value) {
  return String(value).replace(/[0-9]/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
}

function topicsNoun(count) {
  const n = Math.abs(Number(count)) || 0;
  if (n === 1) return 'موضوع';
  if (n === 2) return 'موضوعين';
  if (n >= 3 && n <= 10) return 'مواضيع';
  return 'موضوعًا';
}

function topicsCountLabel(count) {
  const n = Math.max(0, Number(count) || 0);
  if (n === 0) return '0 مواضيع';
  if (n === 1) return 'موضوع واحد';
  if (n === 2) return 'موضوعان';
  return `${n} ${topicsNoun(n)}`;
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function makeButton(label, className, onClick, { ariaLabel, title, disabled = false } = {}) {
  const button = makeEl('button', className, label);
  button.type = 'button';
  if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
  if (title) button.title = title;
  button.disabled = Boolean(disabled);
  if (!disabled && typeof onClick === 'function') button.addEventListener('click', onClick);
  return button;
}

function appendAll(parent, children) {
  const fragment = document.createDocumentFragment();
  for (const child of children) {
    if (child === null || child === undefined) continue;
    if (Array.isArray(child)) appendAll(fragment, child);
    else fragment.append(child);
  }
  parent.append(fragment);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error) {
    // Fall through to the legacy copy mechanism.
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.setAttribute('aria-hidden', 'true');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    area.setSelectionRange(0, area.value.length);
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch (error) {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Toasts, modals and confirm dialog
// ---------------------------------------------------------------------------

function showToast(message, type = 'info', duration = 4200) {
  const icons = { success: '✅', error: '⚠️', warning: '🔔', info: 'ℹ️' };
  const region = els.toastRegion;
  if (!region) return;

  while (region.children.length >= 4) {
    region.firstElementChild.remove();
  }

  const toast = makeEl('div', `toast toast-${type}`);
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const icon = makeEl('span', 'toast-icon', icons[type] || icons.info);
  icon.setAttribute('aria-hidden', 'true');
  const text = makeEl('span', 'toast-text', String(message ?? ''));
  toast.append(icon, text);

  const dismiss = () => {
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 220);
  };

  toast.addEventListener('click', dismiss, { once: true });
  region.append(toast);
  window.setTimeout(dismiss, Math.max(2000, Number(duration) || 4200));
}

function isAnyModalOpen() {
  return MODAL_IDS.some((id) => els[id] && !els[id].hidden);
}

function openModal(id) {
  const modal = els[id];
  if (!modal) return;
  modal.hidden = false;
  document.body.classList.add('modal-open');
}

function closeModal(id) {
  const modal = els[id];
  if (!modal) return;
  modal.hidden = true;
  if (!isAnyModalOpen()) document.body.classList.remove('modal-open');
}

function focusLater(element) {
  if (!element) return;
  window.setTimeout(() => {
    try {
      element.focus();
    } catch (error) {
      // Ignore focus failures in unusual browser environments.
    }
  }, 0);
}

function hideFormError(element) {
  if (!element) return;
  element.textContent = '';
  element.hidden = true;
}

function showFormError(element, message) {
  if (!element) return;
  element.textContent = String(message || '');
  element.hidden = false;
}

function setButtonBusy(button, busy, busyLabel, idleLabel) {
  if (!button) return;
  button.disabled = Boolean(busy);
  button.textContent = busy ? busyLabel : idleLabel;
  button.setAttribute('aria-busy', busy ? 'true' : 'false');
}

function askConfirm({ title, message, confirmLabel = 'تأكيد', cancelLabel = 'إلغاء', danger = true }) {
  if (state.confirmResolver) {
    const previous = state.confirmResolver;
    state.confirmResolver = null;
    previous(false);
  }

  els.confirmModalTitle.textContent = title || 'تأكيد الإجراء';
  els.confirmModalMessage.textContent = message || '';
  els.confirmAcceptBtn.textContent = confirmLabel;
  els.confirmCancelBtn.textContent = cancelLabel;
  els.confirmAcceptBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';

  openModal('confirmModal');
  focusLater(els.confirmCancelBtn);

  return new Promise((resolve) => {
    state.confirmResolver = resolve;
  });
}

function resolveConfirm(value) {
  const resolver = state.confirmResolver;
  state.confirmResolver = null;
  closeModal('confirmModal');
  if (resolver) resolver(Boolean(value));
}

// ---------------------------------------------------------------------------
// Theme, view mode, static config, mode badge
// ---------------------------------------------------------------------------

function normalizeTheme(value) {
  return value === 'dark' ? 'dark' : 'light';
}

function normalizeViewMode(value) {
  return value === 'table' ? 'table' : 'cards';
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  els.themeIcon.textContent = state.theme === 'dark' ? '☀️' : '🌙';
  els.themeLabel.textContent = state.theme === 'dark' ? 'نهاري' : 'ليلي';
  els.themeToggle.setAttribute('aria-pressed', String(state.theme === 'dark'));
  els.themeToggle.setAttribute(
    'aria-label',
    state.theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي',
  );

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.content = state.theme === 'dark' ? '#0b1120' : '#f8fafc';
}

function setTheme(theme, { persist = true } = {}) {
  state.theme = normalizeTheme(theme);
  applyTheme();
  if (persist) safeSetLocal(LOCAL_KEYS.theme, state.theme);
}

function setViewMode(mode, { persist = true } = {}) {
  state.viewMode = normalizeViewMode(mode);
  els.bookingsContainer.dataset.view = state.viewMode;

  const cardsActive = state.viewMode === 'cards';
  els.viewToggleCards.classList.toggle('is-active', cardsActive);
  els.viewToggleTable.classList.toggle('is-active', !cardsActive);
  els.viewToggleCards.setAttribute('aria-pressed', String(cardsActive));
  els.viewToggleTable.setAttribute('aria-pressed', String(!cardsActive));

  if (persist) safeSetLocal(LOCAL_KEYS.viewMode, state.viewMode);
}

function fillStaticConfig() {
  const mapping = [
    ['[data-university]', UNIVERSITY_INFO.university],
    ['[data-college]', UNIVERSITY_INFO.college],
    ['[data-department]', UNIVERSITY_INFO.department],
    ['[data-academic-year]', UNIVERSITY_INFO.academicYear],
    ['[data-report-title]', UNIVERSITY_INFO.reportTitle],
  ];

  for (const [selector, value] of mapping) {
    for (const node of document.querySelectorAll(selector)) {
      node.textContent = String(value ?? '');
    }
  }

  document.title = `${UNIVERSITY_INFO.reportTitle} — ${UNIVERSITY_INFO.university}`;
}

function renderModeBadge() {
  const demo = state.mode === 'demo';
  els.modeBadge.textContent = demo ? 'وضع تجريبي محلي' : 'متصل بـ Firebase';
  els.modeBadge.classList.toggle('is-live', !demo);
  els.modeBadge.title = demo
    ? 'البيانات محفوظة محليًا في هذا المتصفح (LocalStorage).'
    : 'متصل بمشروع Firebase المباشر.';
}

// ---------------------------------------------------------------------------
// My Booking persistence (localStorage)
// ---------------------------------------------------------------------------

function loadMyBookings() {
  const raw = safeGetLocal(LOCAL_KEYS.myBookings);
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const result = {};
    for (const [roundId, receipt] of Object.entries(parsed)) {
      if (roundId === '__proto__' || roundId === 'prototype' || roundId === 'constructor') continue;
      if (isRecord(receipt)) result[roundId] = receipt;
    }
    return result;
  } catch (error) {
    return {};
  }
}

function saveMyBookings() {
  return safeSetLocal(LOCAL_KEYS.myBookings, JSON.stringify(state.myBookings));
}

function getMyReceipt(roundId) {
  if (!roundId || !isRecord(state.myBookings)) return null;
  const receipt = state.myBookings[roundId];
  if (!isRecord(receipt) || typeof receipt.topicId !== 'string' || receipt.topicId === '') return null;
  return receipt;
}

function topicsArray(round) {
  if (!round || !Array.isArray(round.topics)) return [];
  return round.topics;
}

// ---------------------------------------------------------------------------
// Round data helpers
// ---------------------------------------------------------------------------

function isAdmin() {
  return Boolean(state.user);
}

function getViewedRound() {
  if (!state.viewedRoundId) return null;
  return hasOwn(state.roundsMeta, state.viewedRoundId) ? state.roundsMeta[state.viewedRoundId] : null;
}

function getRoundById(roundId) {
  if (!roundId) return null;
  return hasOwn(state.roundsMeta, roundId) ? state.roundsMeta[roundId] : null;
}

function getSortedRounds() {
  return Object.values(state.roundsMeta)
    .filter((round) => isRecord(round))
    .sort((a, b) => {
      const dateCompare = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      if (dateCompare !== 0) return dateCompare;
      return String(a.title || '').localeCompare(String(b.title || ''), 'ar');
    });
}

function fallbackRoundId() {
  const rounds = getSortedRounds();
  if (rounds.length === 0) return null;
  const open = rounds.find((round) => !round.archived);
  return (open || rounds[0]).id;
}

function getTeamSize(round) {
  const n = Number(round && round.teamSize);
  if (!Number.isInteger(n) || n < 1 || n > 6) return 1;
  return n;
}

function getRoundItems(round, bookings) {
  const topics = topicsArray(round);
  const bookingMap = isRecord(bookings) ? bookings : {};

  return topics.map((rawTitle, index) => {
    const topicId = topicIdForIndex(index);
    const rawBooking = hasOwn(bookingMap, topicId) ? bookingMap[topicId] : null;
    const booking = isRecord(rawBooking)
      ? {
          students: Array.isArray(rawBooking.students) ? rawBooking.students : [],
          note: typeof rawBooking.note === 'string' ? rawBooking.note : '',
          bookedAt: typeof rawBooking.bookedAt === 'string' ? rawBooking.bookedAt : '',
        }
      : null;

    return {
      topicId,
      number: index + 1,
      title: typeof rawTitle === 'string' ? rawTitle : String(rawTitle ?? ''),
      booking,
      booked: Boolean(booking),
    };
  });
}

function getStats(items) {
  const total = items.length;
  const booked = items.filter((item) => item.booked).length;
  const available = total - booked;
  const percent = total > 0 ? Math.round((booked / total) * 100) : 0;
  return { total, booked, available, percent };
}

function studentBlockReason(round, roundId = state.viewedRoundId) {
  if (!round) return 'ROUND_NOT_FOUND';
  if (round.archived) return 'ROUND_ARCHIVED';
  if (round.locked) return 'ROUND_LOCKED';
  if (!state.activeRoundId || roundId !== state.activeRoundId) return 'ROUND_NOT_ACTIVE';
  return null;
}

function canStudentBookRound(round, roundId = state.viewedRoundId) {
  return studentBlockReason(round, roundId) === null;
}

function bookingClosedChipText(round) {
  if (!round) return 'غير متاح';
  if (round.archived) return 'مؤرشف — للاطلاع فقط';
  if (round.locked) return 'مقفل — الحجز متوقف';
  if (state.viewedRoundId !== state.activeRoundId) return 'غير نشط — للاطلاع فقط';
  return 'غير متاح';
}

function notePolicyText(round) {
  if (!round.allowNote) return 'غير مفعّلة';
  return round.noteRequired ? 'إلزامية' : 'اختيارية';
}

function roundStateLabel(round) {
  if (!round) return 'لا توجد جولة';
  const parts = [];
  parts.push(round.id === state.activeRoundId ? 'الجولة النشطة' : 'جولة غير نشطة');
  parts.push(round.archived ? 'مؤرشفة — للاطلاع فقط' : round.locked ? 'مقفلة مؤقتًا' : 'مفتوحة للحجز');
  return parts.join(' • ');
}

function matchesSearch(item, normalizedTokens) {
  if (normalizedTokens.length === 0) return true;
  const students = item.booked && item.booking ? item.booking.students : [];
  const haystack = normalizeArabic(
    `${item.number} ${toArabicDigits(item.number)} ${item.title} ${students.join(' ')}`,
  );
  return normalizedTokens.every((token) => haystack.includes(token));
}

function getVisibleItems(items) {
  const tokens = normalizeArabic(state.search).split(' ').filter(Boolean);
  return items.filter((item) => {
    if (state.filter === 'available' && item.booked) return false;
    if (state.filter === 'booked' && !item.booked) return false;
    return matchesSearch(item, tokens);
  });
}

// ---------------------------------------------------------------------------
// Header badges, stats and round switcher
// ---------------------------------------------------------------------------

function makeBadge(text, variant) {
  return makeEl('span', `badge badge-${variant}`, text);
}

function makeStatusBadge(booked) {
  return makeEl(
    'span',
    `status-badge ${booked ? 'status-booked' : 'status-available'}`,
    booked ? '● محجوز' : '○ متاح',
  );
}

function renderRoundSwitcher() {
  const select = els.roundSwitcher;
  select.replaceChildren();

  const rounds = getSortedRounds();
  if (rounds.length === 0) {
    const option = makeEl('option', '', 'لا توجد جولات متاحة');
    option.value = '';
    select.append(option);
    select.disabled = true;
    return;
  }

  select.disabled = false;
  const activeRound = state.activeRoundId
    ? rounds.find((round) => round.id === state.activeRoundId) || null
    : null;

  const appendGroup = (label, list, formatter) => {
    if (list.length === 0) return;
    const group = document.createElement('optgroup');
    group.label = label;
    for (const round of list) {
      const option = document.createElement('option');
      option.value = round.id;
      option.textContent = formatter(round);
      group.append(option);
    }
    select.append(group);
  };

  if (activeRound) {
    appendGroup('الجولة النشطة', [activeRound], (round) => {
      const markers = ['⭐'];
      if (round.archived) markers.push('🗄️');
      if (round.locked) markers.push('🔒');
      return `${markers.join('')} ${round.title || 'جولة بدون عنوان'} — ${round.course || '—'} (نشطة)`;
    });
  }

  const others = rounds.filter((round) => round.id !== (activeRound && activeRound.id) && !round.archived);
  appendGroup('جولات غير نشطة', others, (round) => {
    const locked = round.locked ? ' 🔒' : '';
    return `📘 ${round.title || 'جولة بدون عنوان'} — ${round.course || '—'} (غير نشطة)${locked}`;
  });

  const archived = rounds.filter((round) => round.id !== (activeRound && activeRound.id) && round.archived);
  appendGroup('الأرشيف', archived, (round) => {
    const locked = round.locked ? ' 🔒' : '';
    return `🗄️ ${round.title || 'جولة بدون عنوان'} — ${round.course || '—'} (مؤرشفة)${locked}`;
  });

  if (state.viewedRoundId && hasOwn(state.roundsMeta, state.viewedRoundId)) {
    select.value = state.viewedRoundId;
  }
}

function renderRoundHero() {
  const round = getViewedRound();
  if (!round) {
    els.roundInfoSection.hidden = true;
    return;
  }

  els.roundInfoSection.hidden = false;
  els.roundTitle.textContent = round.title || 'جولة بدون عنوان';
  els.roundCourse.textContent = round.course ? `المادة: ${round.course}` : 'المادة: —';
  els.roundPolicy.textContent = `👥 عدد أعضاء الفريق: ${getTeamSize(round)} • 📝 الملاحظة / الشعبة: ${notePolicyText(round)}`;

  const badges = [];
  const active = state.activeRoundId === round.id;
  if (active) badges.push(makeBadge('⭐ الجولة النشطة', 'active'));
  else badges.push(makeBadge('📘 جولة غير نشطة', 'inactive'));
  if (round.archived) badges.push(makeBadge('🗄️ مؤرشفة', 'archived'));
  if (round.locked) badges.push(makeBadge('🔒 مقفلة', 'locked'));
  if (active && !round.archived && !round.locked) badges.push(makeBadge('🔓 مفتوحة للحجز', 'open'));
  els.roundBadges.replaceChildren(...badges);

  const stats = getStats(getRoundItems(round, state.bookings));
  els.statTotal.textContent = String(stats.total);
  els.statBooked.textContent = String(stats.booked);
  els.statAvailable.textContent = String(stats.available);
  els.statPercent.textContent = `${stats.percent}%`;

  els.progressFill.style.width = `${stats.percent}%`;
  els.progressBar.setAttribute('aria-valuenow', String(stats.percent));
  els.progressText.textContent =
    stats.total === 0
      ? 'لا توجد مواضيع في هذه الجولة بعد.'
      : `تم حجز ${stats.booked} من أصل ${stats.total} ${topicsNoun(stats.total)} (${stats.percent}%)`;
}

function renderAdminToolbar() {
  if (!isAdmin()) {
    els.adminToolbar.hidden = true;
    return;
  }

  els.adminToolbar.hidden = false;

  const round = getViewedRound();
  if (!round) {
    els.adminToolbarRoundLabel.textContent = 'لا توجد جولة محددة — يمكنك إنشاء جولة جديدة من الزر أدناه.';
    els.adminNewRoundBtn.disabled = false;
    for (const button of [
      els.adminLockBtn,
      els.adminArchiveBtn,
      els.adminSetActiveBtn,
      els.adminExportBtn,
      els.adminPrintBtn,
      els.adminCopyListBtn,
      els.adminResetBtn,
      els.adminDeleteRoundBtn,
    ]) {
      button.disabled = true;
    }
    els.adminLockBtn.title = 'لا توجد جولة محددة.';
    els.adminArchiveBtn.title = 'لا توجد جولة محددة.';
    els.adminSetActiveBtn.title = 'لا توجد جولة محددة.';
    els.adminExportBtn.title = 'لا توجد جولة محددة.';
    els.adminPrintBtn.title = 'لا توجد جولة محددة.';
    els.adminCopyListBtn.title = 'لا توجد جولة محددة.';
    els.adminResetBtn.title = 'لا توجد جولة محددة.';
    els.adminDeleteRoundBtn.title = 'لا توجد جولة محددة.';
    els.adminSignOutBtn.disabled = false;
    return;
  }

  const items = getRoundItems(round, state.bookings);
  const stats = getStats(items);
  const isActive = state.viewedRoundId === state.activeRoundId;

  els.adminToolbarRoundLabel.textContent = `إدارة الجولة: ${round.title || 'بدون عنوان'} — ${round.course || '—'}`;

  els.adminNewRoundBtn.disabled = false;

  els.adminLockBtn.textContent = round.locked ? '🔓 فتح الجولة' : '🔒 قفل الجولة';
  els.adminLockBtn.disabled = false;
  els.adminLockBtn.title = round.locked
    ? 'فتح الجولة للسماح بالحجز للطلاب.'
    : 'قفل الجولة مؤقتًا لمنع الحجوزات الجديدة.';

  els.adminArchiveBtn.textContent = round.archived ? '♻️ إلغاء الأرشفة' : '🗄️ أرشفة الجولة';
  els.adminArchiveBtn.disabled = false;
  els.adminArchiveBtn.title = round.archived
    ? 'إعادة الجولة إلى قائمة الجولات غير المؤرشفة.'
    : 'نقل الجولة إلى الأرشيف لتصبح للاطلاع فقط.';

  els.adminSetActiveBtn.textContent = isActive ? '⭐ الجولة النشطة حاليًا' : '⭐ تعيين كجولة نشطة';
  els.adminSetActiveBtn.disabled = isActive || round.archived;
  els.adminSetActiveBtn.title = round.archived
    ? 'ألغِ أرشفة الجولة أولًا لتتمكن من تعيينها كجولة نشطة.'
    : isActive
      ? 'هذه الجولة هي النشطة بالفعل.'
      : 'تعيين هذه الجولة كجولة نشطة للطلاب.';

  const loaded = state.bookingsLoaded;
  els.adminExportBtn.disabled = !loaded;
  els.adminExportBtn.title = loaded ? 'تنزيل ملف Excel رسمي بكل المواضيع والحجوزات.' : 'جارٍ تحميل الحجوزات...';

  els.adminPrintBtn.disabled = !loaded;
  els.adminPrintBtn.title = loaded
    ? 'طباعة التقرير الرسمي أو حفظه بصيغة PDF (A4).'
    : 'جارٍ تحميل الحجوزات...';

  els.adminCopyListBtn.disabled = !loaded || items.length === 0;
  els.adminCopyListBtn.title = !loaded
    ? 'جارٍ تحميل الحجوزات...'
    : items.length === 0
      ? 'لا توجد مواضيع لنسخها.'
      : 'نسخ قائمة المواضيع والحجوزات كنص منسق.';

  els.adminResetBtn.disabled = !loaded || stats.booked === 0;
  els.adminResetBtn.title = !loaded
    ? 'جارٍ تحميل الحجوزات...'
    : stats.booked === 0
      ? 'لا توجد حجوزات لإعادة تعيينها.'
      : 'حذف جميع حجوزات هذه الجولة.';

  els.adminDeleteRoundBtn.disabled = !loaded;
  els.adminDeleteRoundBtn.title = loaded
    ? 'حذف الجولة نهائيًا مع جميع مواضيعها وحجوزاتها.'
    : 'جارٍ تحميل الحجوزات...';

  els.adminSignOutBtn.disabled = false;
}

// ---------------------------------------------------------------------------
// Auth UI
// ---------------------------------------------------------------------------

function renderAuthUI() {
  const user = state.user;
  els.authStatus.hidden = !user;
  els.authStatus.textContent = user
    ? `المشرف: ${user.email || '—'}${user.isDemo ? ' • تجريبي' : ''}`
    : '';

  els.authBtn.textContent = user ? 'تسجيل الخروج' : 'دخول المشرف';
  els.authBtn.classList.toggle('btn-outline', !user);
  els.authBtn.classList.toggle('btn-danger-soft', Boolean(user));
  els.authBtn.setAttribute('aria-label', user ? 'تسجيل خروج المشرف' : 'دخول المشرف');
}

// ---------------------------------------------------------------------------
// Banners (My Booking + read-only state)
// ---------------------------------------------------------------------------

function renderMyBookingBanner() {
  const round = getViewedRound();
  const receipt = round ? getMyReceipt(round.id) : null;

  if (!round || !receipt) {
    els.myBookingBanner.hidden = true;
    els.myBookingText.textContent = '';
    return;
  }

  const items = getRoundItems(round, state.bookings);
  const item = items.find((entry) => entry.topicId === receipt.topicId) || null;
  const actualBooking =
    state.bookingsLoaded && hasOwn(state.bookings, receipt.topicId) && isRecord(state.bookings[receipt.topicId])
      ? state.bookings[receipt.topicId]
      : null;

  if (state.bookingsLoaded && !actualBooking) {
    els.myBookingBanner.hidden = true;
    els.myBookingText.textContent = '';
    return;
  }

  const number = item ? item.number : receipt.topicNumber || '—';
  const title = item ? item.title : receipt.topicTitle || 'موضوع محجوز';
  const students = actualBooking
    ? actualBooking.students
    : Array.isArray(receipt.students)
      ? receipt.students
      : [];
  const namesText = students.length > 0 ? students.join('، ') : '—';

  els.myBookingText.textContent = `الموضوع (${number}): ${title} — الطلاب: ${namesText}`;
  els.myBookingBanner.hidden = false;
}

function renderReadOnlyBanner() {
  const round = getViewedRound();
  if (!round) {
    els.lockBanner.hidden = true;
    return;
  }

  const admin = isAdmin();
  const isActive = state.viewedRoundId === state.activeRoundId;
  let icon = '🔒';
  let text = '';
  let show = true;

  if (round.archived) {
    icon = '🗄️';
    text = admin
      ? 'هذه الجولة مؤرشفة (للاطلاع فقط للطلاب). كمسؤول يمكنك إدارة الحجوزات وإضافة حجوزات جديدة.'
      : 'هذه الجولة مؤرشفة — للاطلاع فقط. الحجز غير متاح.';
  } else if (round.locked) {
    icon = '🔒';
    text = admin
      ? 'هذه الجولة مقفلة مؤقتًا للطلاب. كمسؤول يمكنك إدارة الحجوزات وإضافة حجوزات جديدة.'
      : 'هذه الجولة مقفلة مؤقتًا — الحجز متوقف حتى يفتحها المشرف.';
  } else if (!isActive || !state.activeRoundId) {
    icon = '📘';
    text = admin
      ? 'هذه الجولة ليست الجولة النشطة حاليًا. يمكن للطلاب تصفحها فقط، وكمسؤول يمكنك إدارتها.'
      : 'هذه الجولة ليست الجولة النشطة حاليًا — يمكنك تصفحها فقط.';
  } else {
    show = false;
  }

  els.lockBanner.hidden = !show;
  if (show) {
    els.lockBannerIcon.textContent = icon;
    els.lockBannerText.textContent = text;
  }
}

function renderBanners() {
  renderMyBookingBanner();
  renderReadOnlyBanner();
}

// ---------------------------------------------------------------------------
// Empty state, filters, search
// ---------------------------------------------------------------------------

function showEmptyState(icon, title, text) {
  els.emptyStateIcon.textContent = icon;
  els.emptyStateTitle.textContent = title;
  els.emptyStateText.textContent = text;
  els.emptyState.hidden = false;
}

function hideEmptyState() {
  els.emptyState.hidden = true;
}

function updateSearchClearButton() {
  els.searchClearBtn.hidden = els.searchInput.value.length === 0;
}

function updateFilterCounts(items, loading = false) {
  const stats = getStats(items);
  els.filterAllCount.textContent = loading ? '…' : String(stats.total);
  els.filterAvailableCount.textContent = loading ? '…' : String(stats.available);
  els.filterBookedCount.textContent = loading ? '…' : String(stats.booked);

  const activeFilter = state.filter;
  for (const [name, button] of [
    ['all', els.filterAll],
    ['available', els.filterAvailable],
    ['booked', els.filterBooked],
  ]) {
    const isActive = name === activeFilter;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }
}

function clearFilters() {
  state.search = '';
  state.filter = 'all';
  els.searchInput.value = '';
  renderBookings();
  focusLater(els.searchInput);
}

// ---------------------------------------------------------------------------
// Cards & table rendering
// ---------------------------------------------------------------------------

function buildTopicActions(item, round, compact = false) {
  const container = makeEl('div', compact ? 'row-actions' : 'topic-actions');
  const admin = isAdmin();

  if (admin) {
    if (item.booked) {
      container.append(
        makeButton(
          compact ? 'تعديل' : '✏️ تعديل',
          `btn btn-outline ${compact ? 'btn-sm' : 'btn-sm'}`,
          () => openBookingModal(item.topicId, { edit: true }),
          { ariaLabel: `تعديل حجز الموضوع رقم ${item.number}` },
        ),
        makeButton(
          compact ? 'إلغاء' : '🗑️ إلغاء',
          'btn btn-danger-soft btn-sm',
          () => {
            void handleCancelBooking(item.topicId);
          },
          { ariaLabel: `إلغاء حجز الموضوع رقم ${item.number}` },
        ),
      );
    } else {
      container.append(
        makeButton(
          compact ? 'حجز' : '➕ حجز باسم فريق',
          'btn btn-primary btn-sm',
          () => openBookingModal(item.topicId, { edit: false }),
          { ariaLabel: `إضافة حجز للموضوع رقم ${item.number}` },
        ),
      );
    }
    return container;
  }

  if (!item.booked) {
    if (canStudentBookRound(round)) {
      container.append(
        makeButton(
          compact ? 'احجز' : 'احجز الموضوع',
          'btn btn-primary btn-sm',
          () => openBookingModal(item.topicId, { edit: false }),
          { ariaLabel: `حجز الموضوع رقم ${item.number}` },
        ),
      );
    } else if (compact) {
      const chip = makeEl('span', 'readonly-chip', 'غير متاح');
      chip.title = bookingClosedChipText(round);
      container.append(chip);
    } else {
      const closedIcon = round.archived ? '🗄️' : round.locked ? '🔒' : '📘';
      container.append(makeEl('span', 'readonly-chip', `${closedIcon} ${bookingClosedChipText(round)}`));
    }
  }

  return container;
}

function buildTopicCard(item, round, myReceipt) {
  const card = makeEl('article', 'topic-card');
  card.dataset.status = item.booked ? 'booked' : 'available';
  card.dataset.topicId = item.topicId;

  const head = makeEl('div', 'topic-card-head');
  head.append(makeEl('span', 'topic-number', `موضوع ${item.number}`));

  const badges = makeEl('div', 'card-badges');
  badges.append(makeStatusBadge(item.booked));
  if (myReceipt && myReceipt.topicId === item.topicId && item.booked) {
    badges.append(makeEl('span', 'my-tag', 'حجزي'));
  }
  head.append(badges);
  card.append(head);

  card.append(makeEl('h3', 'topic-title', item.title || 'موضوع بدون عنوان'));

  const team = makeEl('div', 'topic-team');
  if (item.booked) {
    const students = item.booking.students || [];
    const list = makeEl('ul', 'student-list');
    if (students.length > 0) {
      for (const name of students) list.append(makeEl('li', '', name));
    } else {
      list.append(makeEl('li', 'cell-empty', 'لم تُسجل أسماء الطلاب'));
    }
    team.append(list);
  } else {
    team.append(makeEl('p', 'available-hint', 'هذا الموضوع متاح للحجز — كن أول من يحجزه!'));
  }
  card.append(team);

  if (item.booked) {
    const meta = makeEl('div', 'topic-card-meta');
    if (round.allowNote) {
      const noteP = makeEl('p');
      noteP.append(
        makeEl('span', 'meta-label', 'الملاحظة / الشعبة: '),
        document.createTextNode(item.booking.note || '—'),
      );
      meta.append(noteP);
    }
    const timeP = makeEl('p');
    timeP.append(
      makeEl('span', 'meta-label', 'وقت الحجز: '),
      makeEl('span', 'topic-time-latin', formatTimeLatin(item.booking.bookedAt) || '—'),
    );
    meta.append(timeP);
    card.append(meta);
  }

  const actions = buildTopicActions(item, round, false);
  if (actions.childNodes.length > 0) card.append(actions);

  return card;
}

function buildTableHeader(round) {
  const fragment = document.createDocumentFragment();
  const teamSize = getTeamSize(round);
  const headers = ['ت', 'عنوان البحث'];
  for (let i = 1; i <= teamSize; i += 1) headers.push(`الطالب ${i}`);
  if (round.allowNote) headers.push('الملاحظة / الشعبة');
  headers.push('الحالة', 'وقت الحجز', 'إجراءات');

  for (const text of headers) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = text;
    fragment.append(th);
  }
  return fragment;
}

function buildTableRow(item, round) {
  const row = document.createElement('tr');
  row.dataset.status = item.booked ? 'booked' : 'available';
  row.dataset.topicId = item.topicId;

  const teamSize = getTeamSize(round);
  const students = item.booked ? item.booking.students || [] : [];

  row.append(makeEl('td', 'cell-index', item.number));
  row.append(makeEl('td', 'cell-title', item.title || 'موضوع بدون عنوان'));

  for (let i = 0; i < teamSize; i += 1) {
    const name = students[i];
    if (name) {
      const td = makeEl('td', 'cell-student', name);
      td.dir = 'auto';
      row.append(td);
    } else {
      row.append(makeEl('td', 'cell-student cell-empty', '—'));
    }
  }

  if (round.allowNote) {
    const note = item.booked ? item.booking.note || '' : '';
    const td = makeEl('td', `cell-note${note ? '' : ' cell-empty'}`, note || '—');
    if (note) td.dir = 'auto';
    row.append(td);
  }

  const statusTd = makeEl('td', 'cell-status');
  statusTd.append(makeStatusBadge(item.booked));
  row.append(statusTd);

  const timeTd = makeEl('td', 'cell-time');
  const timeText = item.booked ? formatTimeLatin(item.booking.bookedAt) : '';
  if (timeText) timeTd.append(makeEl('span', 'cell-time-latin', timeText));
  else timeTd.append(makeEl('span', 'cell-empty', '—'));
  row.append(timeTd);

  const actionsTd = makeEl('td', 'cell-actions');
  const actions = buildTopicActions(item, round, true);
  if (actions.childNodes.length > 0) actionsTd.append(actions);
  else actionsTd.append(makeEl('span', 'cell-empty', '—'));
  row.append(actionsTd);

  return row;
}

function renderBookings() {
  updateSearchClearButton();

  const round = getViewedRound();
  if (!round) {
    els.bookingsSection.hidden = true;
    els.cardsGrid.replaceChildren();
    els.cardsGrid.hidden = true;
    els.bookingsTableHead.replaceChildren();
    els.bookingsTableBody.replaceChildren();
    els.tableWrap.hidden = true;
    els.noResults.hidden = true;
    els.resultsCount.textContent = '';
    updateFilterCounts([]);
    showEmptyState(
      '📭',
      'لا توجد جولات بعد',
      isAdmin()
        ? 'ابدأ بإنشاء أول جولة من لوحة تحكم المشرف بالأعلى.'
        : 'لم يقم المشرف بإنشاء أي جولة بعد. يرجى العودة لاحقًا.',
    );
    return;
  }

  const items = getRoundItems(round, state.bookings);
  updateFilterCounts(items, !state.bookingsLoaded);

  if (items.length === 0) {
    els.bookingsSection.hidden = true;
    els.cardsGrid.replaceChildren();
    els.cardsGrid.hidden = true;
    els.bookingsTableHead.replaceChildren();
    els.bookingsTableBody.replaceChildren();
    els.tableWrap.hidden = true;
    els.noResults.hidden = true;
    els.resultsCount.textContent = '';
    showEmptyState(
      '📝',
      'لا توجد مواضيع في هذه الجولة',
      isAdmin()
        ? 'يمكنك إنشاء جولة جديدة تحتوي على مواضيع، أو إضافة مواضيع لجولة أخرى من القائمة.'
        : 'لم تُضف مواضيع لهذه الجولة بعد. يرجى العودة لاحقًا.',
    );
    return;
  }

  hideEmptyState();
  els.bookingsSection.hidden = false;

  if (!state.bookingsLoaded) {
    els.cardsGrid.hidden = true;
    els.tableWrap.hidden = true;
    els.noResults.hidden = true;
    els.resultsCount.textContent = 'جارٍ تحميل الحجوزات...';
    return;
  }

  const visibleItems = getVisibleItems(items);
  els.resultsCount.textContent = `عرض ${visibleItems.length} من أصل ${items.length} ${topicsNoun(items.length)}`;

  if (visibleItems.length === 0) {
    els.cardsGrid.hidden = true;
    els.tableWrap.hidden = true;
    els.cardsGrid.replaceChildren();
    els.bookingsTableHead.replaceChildren();
    els.bookingsTableBody.replaceChildren();
    els.noResults.hidden = false;
    return;
  }

  els.noResults.hidden = true;
  els.cardsGrid.hidden = false;
  els.tableWrap.hidden = false;

  const myReceipt = getMyReceipt(round.id);
  const cardsFragment = document.createDocumentFragment();
  for (const item of visibleItems) cardsFragment.append(buildTopicCard(item, round, myReceipt));
  els.cardsGrid.replaceChildren(cardsFragment);

  els.bookingsTableHead.replaceChildren(buildTableHeader(round));
  const bodyFragment = document.createDocumentFragment();
  for (const item of visibleItems) bodyFragment.append(buildTableRow(item, round));
  els.bookingsTableBody.replaceChildren(bodyFragment);
}

// ---------------------------------------------------------------------------
// Print-only formal report
// ---------------------------------------------------------------------------

function renderPrintArea() {
  const round = getViewedRound();
  const items = round ? getRoundItems(round, state.bookings) : [];
  const stats = getStats(items);
  const exportedAt = formatTimeLatin(new Date().toISOString());

  els.printRoundTitle.textContent = round ? round.title || 'جولة بدون عنوان' : '—';
  els.printCourse.textContent = round ? `المادة: ${round.course || '—'}` : '';
  els.printRoundState.textContent = round ? `حالة الجولة: ${roundStateLabel(round)}` : '';
  els.printExportDate.textContent = `وقت التصدير: ${exportedAt || '—'}`;

  els.printStatTotal.textContent = String(stats.total);
  els.printStatBooked.textContent = String(stats.booked);
  els.printStatAvailable.textContent = String(stats.available);
  els.printStatPercent.textContent = `${stats.percent}%`;

  els.printTableHead.replaceChildren();
  els.printTableBody.replaceChildren();

  if (!round || items.length === 0) {
    els.printTable.hidden = true;
    els.printEmptyNote.hidden = false;
    return;
  }

  els.printTable.hidden = false;
  els.printEmptyNote.hidden = true;

  const teamSize = getTeamSize(round);
  const headerRow = document.createElement('tr');
  const headerTexts = ['ت', 'عنوان البحث'];
  for (let i = 1; i <= teamSize; i += 1) headerTexts.push(`الطالب ${i}`);
  if (round.allowNote) headerTexts.push('الملاحظة / الشعبة');
  headerTexts.push('الحالة', 'وقت الحجز');

  headerTexts.forEach((text, index) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = text;
    if (index === 0) th.className = 'print-col-index';
    else if (index === 1) th.className = 'print-col-topic';
    else if (index >= 2 && index < 2 + teamSize) th.className = 'print-col-student';
    else if (round.allowNote && index === 2 + teamSize) th.className = 'print-col-note';
    else if (index === headerTexts.length - 2) th.className = 'print-col-status';
    else th.className = 'print-col-time';
    headerRow.append(th);
  });

  const bodyFragment = document.createDocumentFragment();

  for (const item of items) {
    const row = document.createElement('tr');
    row.append(makeEl('td', 'print-col-index', item.number));

    const titleCell = makeEl('td', 'print-col-topic', item.title || 'موضوع بدون عنوان');
    titleCell.dir = 'auto';
    row.append(titleCell);

    const students = item.booked ? item.booking.students || [] : [];
    for (let i = 0; i < teamSize; i += 1) {
      const name = students[i] || '';
      const cell = makeEl('td', 'print-col-student', name || '—');
      if (name) cell.dir = 'auto';
      row.append(cell);
    }

    if (round.allowNote) {
      const note = item.booked ? item.booking.note || '' : '';
      const noteCell = makeEl('td', 'print-col-note', note || '—');
      if (note) noteCell.dir = 'auto';
      row.append(noteCell);
    }

    row.append(makeEl('td', 'print-col-status', item.booked ? 'محجوز' : 'متاح'));
    row.append(
      makeEl(
        'td',
        'print-col-time',
        item.booked ? formatTimeLatin(item.booking.bookedAt) || '—' : '—',
      ),
    );

    bodyFragment.append(row);
  }

  els.printTableHead.append(headerRow);
  els.printTableBody.append(bodyFragment);
}

// ---------------------------------------------------------------------------
// Subscriptions and round switching
// ---------------------------------------------------------------------------

function detachSubscriptions() {
  const subs = state.subscriptions;
  for (const key of ['bookings', 'active', 'meta', 'auth']) {
    if (typeof subs[key] === 'function') {
      try {
        subs[key]();
      } catch (error) {
        // Ignore cleanup errors.
      }
    }
    subs[key] = null;
    if (key === 'bookings') state.bookingsRoundId = null;
  }
}

function reconcileMyReceipt() {
  const roundId = state.viewedRoundId;
  if (!roundId || !state.bookingsLoaded) return;
  const receipt = getMyReceipt(roundId);
  if (!receipt) return;
  if (!hasOwn(state.bookings, receipt.topicId)) {
    delete state.myBookings[roundId];
    saveMyBookings();
  }
}

function switchViewedRound(roundId) {
  const nextRoundId = roundId && hasOwn(state.roundsMeta, roundId) ? roundId : null;

  // Cleanly detach the previous round's bookings listener before subscribing
  // to the newly viewed round.
  if (typeof state.subscriptions.bookings === 'function') {
    state.subscriptions.bookings();
    state.subscriptions.bookings = null;
  }

  state.viewedRoundId = nextRoundId;
  state.bookingsRoundId = nextRoundId;
  state.bookings = {};
  state.bookingsLoaded = nextRoundId === null;
  state.search = '';
  state.filter = 'all';
  els.searchInput.value = '';

  renderAll();

  if (!nextRoundId || !state.storage) return;

  const subscribedRoundId = nextRoundId;
  const unsubscribe = state.storage.subscribeRoundBookings(subscribedRoundId, (bookings) => {
    if (state.viewedRoundId !== subscribedRoundId) return;
    state.bookings = isRecord(bookings) ? bookings : {};
    state.bookingsLoaded = true;
    reconcileMyReceipt();
    renderAll();
  });

  if (state.viewedRoundId === subscribedRoundId) {
    state.subscriptions.bookings = unsubscribe;
  } else {
    unsubscribe();
  }
}

function reconcileViewedRound() {
  const meta = state.roundsMeta;
  const viewedValid = Boolean(state.viewedRoundId && hasOwn(meta, state.viewedRoundId));
  const activeValid = Boolean(state.activeRoundId && hasOwn(meta, state.activeRoundId));
  let desired = null;

  if (state.followActive) {
    if (!state.activeLoaded) {
      // Wait for the first activeRoundId emission before auto-selecting.
      desired = viewedValid ? state.viewedRoundId : null;
    } else if (activeValid) {
      desired = state.activeRoundId;
    } else {
      desired = viewedValid ? state.viewedRoundId : fallbackRoundId();
    }
  } else if (viewedValid) {
    desired = state.viewedRoundId;
  } else {
    desired = activeValid ? state.activeRoundId : fallbackRoundId();
  }

  const hasSubscriptionForViewed =
    Boolean(state.subscriptions.bookings) && state.bookingsRoundId === state.viewedRoundId;

  if (desired !== state.viewedRoundId || (desired !== null && !hasSubscriptionForViewed)) {
    switchViewedRound(desired);
  }
}

function handleAuthChange(user) {
  state.user = user || null;
  renderAuthUI();
  renderAdminToolbar();
  renderBanners();
  renderBookings();

  if (state.user && !els.loginModal.hidden && !state.loginSubmitting) {
    closeModal('loginModal');
  }
}

function handleActiveRoundChange(activeId) {
  state.activeRoundId = typeof activeId === 'string' && activeId !== '' ? activeId : null;
  state.activeLoaded = true;
  reconcileViewedRound();
  renderAll();
}

function handleRoundsMetaChange(meta) {
  state.roundsMeta = isRecord(meta) ? meta : {};
  reconcileViewedRound();
  renderAll();
}

function attachSubscriptions() {
  detachSubscriptions();
  state.activeLoaded = false;
  state.subscriptions.auth = state.storage.onAuthChange(handleAuthChange);
  state.subscriptions.active = state.storage.subscribeActiveRoundId(handleActiveRoundChange);
  state.subscriptions.meta = state.storage.subscribeRoundsMeta(handleRoundsMetaChange);
}

function renderAll() {
  renderRoundSwitcher();
  renderRoundHero();
  renderBanners();
  renderAdminToolbar();
  renderBookings();
  renderPrintArea();
}

// ---------------------------------------------------------------------------
// Booking modal (form -> review -> submit)
// ---------------------------------------------------------------------------

function setBookingStep(step) {
  const review = step === 'review';
  state.bookingStep = review ? 'review' : 'form';
  els.bookingFormStep.hidden = review;
  els.bookingReviewStep.hidden = !review;
  hideFormError(els.bookingFormError);
  hideFormError(els.bookingReviewError);
  const modalBody = els.bookingModal.querySelector('.modal-body');
  if (modalBody) modalBody.scrollTop = 0;
}

function buildStudentInputs(round, editingBooking) {
  const teamSize = getTeamSize(round);
  els.studentInputs.replaceChildren();
  els.studentInputsHint.textContent = `(${teamSize} ${teamSize === 1 ? 'طالب' : teamSize === 2 ? 'طالبان' : 'طلاب'})`;

  const fragment = document.createDocumentFragment();
  for (let i = 0; i < teamSize; i += 1) {
    const field = makeEl('div', 'student-field');
    const inputId = `studentNameInput-${i + 1}`;
    const label = makeEl('label', '', `اسم الطالب ${i + 1}`);
    label.htmlFor = inputId;

    const input = document.createElement('input');
    input.type = 'text';
    input.id = inputId;
    input.className = 'input';
    input.maxLength = 90;
    input.autocomplete = 'off';
    input.dir = 'auto';
    input.placeholder = `الاسم الكامل للطالب ${i + 1}`;
    if (editingBooking && Array.isArray(editingBooking.students) && editingBooking.students[i]) {
      input.value = editingBooking.students[i];
    }

    field.append(label, input);
    fragment.append(field);
  }
  els.studentInputs.append(fragment);
}

function getStudentInputValues() {
  return Array.from(els.studentInputs.querySelectorAll('input')).map((input) => input.value);
}

function openBookingModal(topicId, { edit = false } = {}) {
  const round = getViewedRound();
  if (!round) return;

  const item = getRoundItems(round, state.bookings).find((entry) => entry.topicId === topicId);
  if (!item) {
    showToast('الموضوع المطلوب لم يعد موجودًا في هذه الجولة.', 'warning');
    return;
  }

  const admin = isAdmin();
  if (edit || (admin && item.booked)) {
    if (!admin) {
      showToast(reasonMessage('PERMISSION_DENIED'), 'error');
      return;
    }
    if (!item.booked) {
      showToast(reasonMessage('BOOKING_NOT_FOUND'), 'warning');
      return;
    }
  } else if (item.booked) {
    showToast(reasonMessage('SLOT_TAKEN'), 'warning');
    return;
  } else if (!admin) {
    const block = studentBlockReason(round);
    if (block) {
      showToast(reasonMessage(block), 'warning');
      return;
    }
  }

  const editing = Boolean(edit || (admin && item.booked));
  state.bookingRoundId = round.id;
  state.bookingTopicId = item.topicId;
  state.bookingEditing = editing;
  state.pendingBooking = null;
  state.bookingSubmitting = false;

  els.bookingModalTitle.textContent = editing
    ? 'تعديل بيانات الحجز'
    : admin
      ? 'إضافة حجز باسم فريق'
      : 'حجز موضوع بحث';

  els.bookingTopicTitle.textContent = `موضوع ${item.number}: ${item.title}`;
  els.bookingTopicMeta.textContent = `عدد أعضاء الفريق: ${getTeamSize(round)}${
    round.allowNote ? ` • الملاحظة / الشعبة: ${round.noteRequired ? 'إلزامية' : 'اختيارية'}` : ''
  }`;

  buildStudentInputs(round, editing ? item.booking : null);

  els.bookingNoteGroup.hidden = !round.allowNote;
  els.bookingNoteLabel.textContent = `الملاحظة / الشعبة ${
    round.allowNote && round.noteRequired ? '(مطلوبة)' : '(اختيارية)'
  }`;
  els.bookingNoteInput.value = round.allowNote && editing ? item.booking.note || '' : '';
  els.bookingNoteInput.disabled = false;
  els.bookingNoteInput.required = Boolean(round.allowNote && round.noteRequired);
  els.bookingNoteHint.textContent = round.noteRequired
    ? 'هذه الملاحظة إلزامية لهذه الجولة (مثال: الشعبة أو المجموعة).'
    : 'يمكنك تركها فارغة (مثال: الشعبة أ — المجموعة الأولى).';

  els.bookingConfirmBtn.textContent = 'تأكيد وإرسال';
  els.bookingConfirmBtn.disabled = false;
  els.bookingEditBtn.disabled = false;
  els.bookingModalClose.disabled = false;
  els.bookingCancelBtn.disabled = false;

  setBookingStep('form');
  openModal('bookingModal');

  const firstInput = els.studentInputs.querySelector('input');
  focusLater(firstInput || els.bookingNoteInput);
}

function hideBookingModal() {
  closeModal('bookingModal');
  state.bookingRoundId = null;
  state.bookingTopicId = null;
  state.bookingEditing = false;
  state.bookingStep = 'form';
  state.pendingBooking = null;
}

function closeBookingModal() {
  if (state.bookingSubmitting) return;
  hideBookingModal();
}

function handleBookingFormSubmit(event) {
  event.preventDefault();
  if (state.bookingSubmitting) return;

  const round = getRoundById(state.bookingRoundId);
  if (!round) {
    showFormError(els.bookingFormError, reasonMessage('ROUND_NOT_FOUND'));
    return;
  }

  const item = getRoundItems(round, state.bookings).find((entry) => entry.topicId === state.bookingTopicId);
  if (!item) {
    showFormError(els.bookingFormError, 'لم يعد هذا الموضوع موجودًا في الجولة. يرجى إغلاق النافذة واختيار موضوع آخر.');
    return;
  }

  const admin = isAdmin();
  if (state.bookingEditing) {
    if (!admin) {
      showFormError(els.bookingFormError, reasonMessage('PERMISSION_DENIED'));
      return;
    }
    if (!item.booked) {
      showFormError(els.bookingFormError, reasonMessage('BOOKING_NOT_FOUND'));
      return;
    }
  } else {
    if (item.booked) {
      showFormError(els.bookingFormError, reasonMessage('SLOT_TAKEN'));
      return;
    }
    if (!admin) {
      const block = studentBlockReason(round, state.bookingRoundId);
      if (block) {
        showFormError(els.bookingFormError, reasonMessage(block));
        return;
      }
    }
  }

  const rawStudents = getStudentInputValues();
  const rawNote = round.allowNote ? els.bookingNoteInput.value : '';

  const validation = validateBookingPayload({
    students: rawStudents,
    note: rawNote,
    teamSize: round.teamSize,
    allowNote: round.allowNote,
    noteRequired: round.noteRequired,
    existingBookings: state.bookings,
    editingTopicId: state.bookingEditing ? state.bookingTopicId : null,
  });

  if (!validation.valid) {
    showFormError(els.bookingFormError, validation.error || reasonMessage('INVALID_PAYLOAD'));
    return;
  }

  const pending = {
    students: rawStudents.map(cleanName),
    note: round.allowNote ? cleanName(rawNote) : '',
  };
  state.pendingBooking = pending;

  els.reviewTopicTitle.textContent = `موضوع ${item.number}: ${item.title}`;
  els.reviewStudentsList.replaceChildren(...pending.students.map((name) => makeEl('li', '', name)));
  els.reviewNoteRow.hidden = !round.allowNote;
  els.reviewNoteLabel.textContent = `الملاحظة / الشعبة ${round.noteRequired ? '(مطلوبة)' : '(اختيارية)'}`;
  els.reviewNoteText.textContent = pending.note || 'لا توجد ملاحظة';

  setBookingStep('review');
  focusLater(els.bookingConfirmBtn);
}

function handleBookingEdit() {
  if (state.bookingSubmitting) return;
  setBookingStep('form');
  const firstInput = els.studentInputs.querySelector('input');
  focusLater(firstInput || els.bookingNoteInput);
}

async function handleBookingConfirm() {
  if (state.bookingSubmitting) return;

  const roundId = state.bookingRoundId;
  const topicId = state.bookingTopicId;
  const editing = state.bookingEditing;
  const pending = state.pendingBooking;

  if (!roundId || !topicId || !pending) {
    showFormError(els.bookingReviewError, 'انتهت صلاحية الجلسة. يرجى إعادة فتح نافذة الحجز.');
    return;
  }

  const round = getRoundById(roundId);
  if (!round) {
    showFormError(els.bookingReviewError, reasonMessage('ROUND_NOT_FOUND'));
    return;
  }

  const item = getRoundItems(round, state.bookings).find((entry) => entry.topicId === topicId);
  if (!item) {
    showFormError(els.bookingReviewError, 'لم يعد هذا الموضوع موجودًا في الجولة.');
    return;
  }

  const admin = isAdmin();

  if (editing) {
    if (!admin) {
      showFormError(els.bookingReviewError, reasonMessage('PERMISSION_DENIED'));
      return;
    }
    if (!item.booked) {
      showFormError(els.bookingReviewError, reasonMessage('BOOKING_NOT_FOUND'));
      return;
    }
  } else {
    if (!admin) {
      const block = studentBlockReason(round, roundId);
      if (block) {
        showFormError(els.bookingReviewError, reasonMessage(block));
        return;
      }
    }
    if (hasOwn(state.bookings, topicId) && state.bookings[topicId]) {
      showFormError(els.bookingReviewError, reasonMessage('SLOT_TAKEN'));
      return;
    }
  }

  // Re-validate against the latest booking state before sending.
  const validation = validateBookingPayload({
    students: pending.students,
    note: round.allowNote ? pending.note : '',
    teamSize: round.teamSize,
    allowNote: round.allowNote,
    noteRequired: round.noteRequired,
    existingBookings: state.bookings,
    editingTopicId: editing ? topicId : null,
  });

  if (!validation.valid) {
    showFormError(els.bookingReviewError, validation.error || reasonMessage('INVALID_PAYLOAD'));
    return;
  }

  state.bookingSubmitting = true;
  setButtonBusy(els.bookingConfirmBtn, true, 'جارٍ الإرسال...', 'تأكيد وإرسال');
  els.bookingEditBtn.disabled = true;
  els.bookingModalClose.disabled = true;
  els.bookingCancelBtn.disabled = true;
  hideFormError(els.bookingReviewError);

  const submitted = {
    students: [...pending.students],
    note: round.allowNote ? pending.note : '',
  };

  try {
    if (editing) {
      const result = await state.storage.updateBooking(roundId, topicId, submitted);
      if (!result.ok) {
        showFormError(els.bookingReviewError, reasonMessage(result.reason));
        return;
      }
      hideBookingModal();
      showToast('تم تحديث بيانات الحجز بنجاح.', 'success');
      return;
    }

    const bookedAt = new Date().toISOString();
    const payload = { ...submitted, bookedAt };
    const adminOverride = admin ? { adminOverride: true } : undefined;
    const result = await state.storage.bookTopic(roundId, topicId, payload, adminOverride);

    if (!result.ok) {
      showFormError(els.bookingReviewError, reasonMessage(result.reason));
      return;
    }

    const receipt = {
      roundId,
      roundTitle: round.title || '',
      roundCourse: round.course || '',
      topicId,
      topicNumber: item.number,
      topicTitle: item.title || '',
      students: [...submitted.students],
      note: submitted.note,
      bookedAt,
    };

    hideBookingModal();

    if (!admin) {
      state.myBookings[roundId] = receipt;
      saveMyBookings();
      renderBanners();
      openReceiptModal(receipt);
    } else {
      showToast('تمت إضافة الحجز باسم الفريق بنجاح.', 'success');
    }
  } catch (error) {
    console.error('Booking submission failed:', error);
    showFormError(els.bookingReviewError, reasonMessage('UNKNOWN_ERROR'));
  } finally {
    state.bookingSubmitting = false;
    setButtonBusy(els.bookingConfirmBtn, false, 'جارٍ الإرسال...', 'تأكيد وإرسال');
    els.bookingEditBtn.disabled = false;
    els.bookingModalClose.disabled = false;
    els.bookingCancelBtn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Receipt modal & clipboard text
// ---------------------------------------------------------------------------

function buildReceiptShareText(receipt) {
  const lines = [
    'وصل حجز موضوع بحث',
    `${UNIVERSITY_INFO.university} — ${UNIVERSITY_INFO.college}`,
    `${UNIVERSITY_INFO.department} • ${UNIVERSITY_INFO.academicYear}`,
    '',
    `الجولة: ${receipt.roundTitle || '—'}${receipt.roundCourse ? ` — ${receipt.roundCourse}` : ''}`,
    `الموضوع (${receipt.topicNumber ?? '—'}): ${receipt.topicTitle || '—'}`,
    'الطلاب:',
  ];

  const students = Array.isArray(receipt.students) ? receipt.students : [];
  if (students.length === 0) lines.push('  —');
  else students.forEach((name, index) => lines.push(`  ${index + 1}. ${name}`));

  if (receipt.note) lines.push(`الملاحظة / الشعبة: ${receipt.note}`);
  lines.push(`وقت الحجز: ${formatTimeLatin(receipt.bookedAt) || '—'}`);
  lines.push(`المرجع: ${receipt.roundId || '—'} / ${receipt.topicId || '—'}`);
  return lines.join('\n');
}

function openReceiptModal(receipt) {
  if (!isRecord(receipt)) return;
  state.lastReceipt = receipt;

  els.receiptModalTitle.textContent = 'وصل الحجز';
  els.receiptRound.textContent = receipt.roundTitle
    ? `${receipt.roundTitle}${receipt.roundCourse ? ` — ${receipt.roundCourse}` : ''}`
    : '—';
  els.receiptTopic.textContent = `موضوع ${receipt.topicNumber ?? '—'}: ${receipt.topicTitle || '—'}`;

  const students = Array.isArray(receipt.students) ? receipt.students : [];
  els.receiptStudents.replaceChildren(
    ...(students.length > 0 ? students.map((name) => makeEl('li', '', name)) : [makeEl('li', 'cell-empty', '—')]),
  );

  els.receiptNoteRow.hidden = !receipt.note;
  els.receiptNote.textContent = receipt.note || '';
  els.receiptTime.textContent = formatTimeLatin(receipt.bookedAt) || '—';
  els.receiptRef.textContent = `${receipt.roundId || '—'} / ${receipt.topicId || '—'}`;
  els.receiptCopyStatus.hidden = true;
  els.receiptCopyStatus.textContent = '';
  els.receiptCopyStatus.className = 'copy-status';

  openModal('receiptModal');
  focusLater(els.copyReceiptBtn);
}

function closeReceiptModal() {
  closeModal('receiptModal');
}

async function handleCopyReceipt() {
  const receipt = state.lastReceipt;
  if (!receipt) return;
  const ok = await copyText(buildReceiptShareText(receipt));
  els.receiptCopyStatus.className = `copy-status ${ok ? 'is-success' : 'is-error'}`;
  els.receiptCopyStatus.textContent = ok
    ? 'تم نسخ تفاصيل الحجز إلى الحافظة.'
    : 'تعذر النسخ التلقائي. يمكنك تحديد نص الوصل ونسخه يدويًا.';
  els.receiptCopyStatus.hidden = false;
}

function openMyBookingReceipt() {
  const round = getViewedRound();
  const stored = round ? getMyReceipt(round.id) : null;
  if (!round || !stored) {
    showToast('لا يوجد وصل حجز محفوظ لهذه الجولة على هذا المتصفح.', 'info');
    return;
  }

  const items = getRoundItems(round, state.bookings);
  const item = items.find((entry) => entry.topicId === stored.topicId) || null;
  const actual =
    state.bookingsLoaded && hasOwn(state.bookings, stored.topicId) && isRecord(state.bookings[stored.topicId])
      ? state.bookings[stored.topicId]
      : null;

  const receipt = {
    roundId: round.id,
    roundTitle: round.title || stored.roundTitle || '',
    roundCourse: round.course || stored.roundCourse || '',
    topicId: stored.topicId,
    topicNumber: item ? item.number : stored.topicNumber,
    topicTitle: item ? item.title : stored.topicTitle || '',
    students: actual ? [...actual.students] : Array.isArray(stored.students) ? [...stored.students] : [],
    note: actual ? actual.note || '' : stored.note || '',
    bookedAt: actual ? actual.bookedAt || stored.bookedAt || '' : stored.bookedAt || '',
  };

  openReceiptModal(receipt);
}

// ---------------------------------------------------------------------------
// Admin actions: lock / archive / active / export / print / copy / reset
// ---------------------------------------------------------------------------

async function handleToggleLock() {
  const round = getViewedRound();
  if (!round) return;

  const nextLocked = !round.locked;
  const result = await state.storage.updateRoundMeta(round.id, { locked: nextLocked });
  if (result.ok) {
    showToast(nextLocked ? 'تم قفل الجولة مؤقتًا.' : 'تم فتح الجولة للحجز.', 'success');
  } else {
    showToast(reasonMessage(result.reason), 'error');
  }
}

async function handleToggleArchive() {
  const round = getViewedRound();
  if (!round) return;

  if (round.archived) {
    const result = await state.storage.updateRoundMeta(round.id, { archived: false });
    if (result.ok) showToast('تم إلغاء أرشفة الجولة.', 'success');
    else showToast(reasonMessage(result.reason), 'error');
    return;
  }

  const confirmed = await askConfirm({
    title: 'أرشفة الجولة',
    message: `سيتم نقل الجولة «${round.title || 'بدون عنوان'}» إلى الأرشيف لتصبح للاطلاع فقط، ولن يتمكن الطلاب من الحجز فيها.\n\nيمكنك إلغاء الأرشفة لاحقًا متى شئت.`,
    confirmLabel: 'أرشفة الجولة',
    danger: true,
  });
  if (!confirmed) return;

  const result = await state.storage.updateRoundMeta(round.id, { archived: true });
  if (result.ok) showToast('تم نقل الجولة إلى الأرشيف.', 'success');
  else showToast(reasonMessage(result.reason), 'error');
}

async function handleSetActiveRound() {
  const round = getViewedRound();
  if (!round) return;
  if (round.archived) {
    showToast('لا يمكن تعيين جولة مؤرشفة كجولة نشطة. ألغِ الأرشفة أولًا.', 'warning');
    return;
  }

  const previousFollow = state.followActive;
  state.followActive = true;

  const result = await state.storage.setActiveRound(round.id);
  if (result.ok) {
    showToast('تم تعيين الجولة كجولة نشطة.', 'success');
  } else {
    if (!state.activeLoaded || state.viewedRoundId !== state.activeRoundId) {
      // Restore only when the call did not actually change the active round.
      state.followActive = previousFollow;
    }
    showToast(reasonMessage(result.reason), 'error');
  }
}

function buildExcelFilename(round) {
  const base = `${round.course || ''} - ${round.title || round.id || 'حجوزات'}`
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${base || 'حجوزات'}.xlsx`;
}

function handleExportExcel() {
  const round = getViewedRound();
  if (!round) {
    showToast('لا توجد جولة محددة للتصدير.', 'warning');
    return;
  }

  try {
    const blob = generateExcelBlob({ roundMeta: round, bookings: state.bookings });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildExcelFilename(round);
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('تم تجهيز ملف Excel وبدء تنزيله.', 'success');
  } catch (error) {
    console.error('Excel export failed:', error);
    showToast('تعذر تجهيز ملف Excel. يرجى المحاولة مرة أخرى.', 'error');
  }
}

function handlePrint() {
  if (!getViewedRound()) {
    showToast('لا توجد جولة محددة للطباعة.', 'warning');
    return;
  }
  renderPrintArea();
  window.print();
}

function buildFormattedTextList(round, items) {
  const stats = getStats(items);
  const lines = [
    UNIVERSITY_INFO.reportTitle,
    `${UNIVERSITY_INFO.university} — ${UNIVERSITY_INFO.college} — ${UNIVERSITY_INFO.department}`,
    UNIVERSITY_INFO.academicYear,
    '',
    `الجولة: ${round.title || '—'}`,
    `المادة: ${round.course || '—'}`,
    `حالة الجولة: ${roundStateLabel(round)}`,
    `إجمالي المواضيع: ${stats.total} | المحجوزة: ${stats.booked} | المتاحة: ${stats.available} | نسبة الإنجاز: ${stats.percent}%`,
    '----------------------------------------------------------------',
  ];

  for (const item of items) {
    lines.push(`${item.number}. ${item.title || 'موضوع بدون عنوان'}`);
    if (item.booked) {
      const students = item.booking.students.length > 0 ? item.booking.students.join('، ') : '—';
      lines.push('   الحالة: محجوز');
      lines.push(`   الطلاب: ${students}`);
      if (round.allowNote) lines.push(`   الملاحظة / الشعبة: ${item.booking.note || '—'}`);
      lines.push(`   وقت الحجز: ${formatTimeLatin(item.booking.bookedAt) || '—'}`);
    } else {
      lines.push('   الحالة: متاح');
    }
    lines.push('');
  }

  lines.push(`وقت التصدير: ${formatTimeLatin(new Date().toISOString()) || '—'}`);
  return lines.join('\n');
}

async function handleCopyList() {
  const round = getViewedRound();
  if (!round) return;
  const items = getRoundItems(round, state.bookings);
  const ok = await copyText(buildFormattedTextList(round, items));
  if (ok) showToast('تم نسخ قائمة المواضيع والحجوزات.', 'success');
  else showToast('تعذر النسخ التلقائي إلى الحافظة.', 'error');
}

async function handleResetRound() {
  const round = getViewedRound();
  if (!round) return;

  const stats = getStats(getRoundItems(round, state.bookings));
  if (stats.booked === 0) {
    showToast('لا توجد حجوزات لإعادة تعيينها في هذه الجولة.', 'info');
    return;
  }

  const confirmed = await askConfirm({
    title: 'إعادة تعيين حجوزات الجولة',
    message: `سيتم حذف جميع الحجوزات (${stats.booked}) في الجولة «${round.title || 'بدون عنوان'}» نهائيًا، وستعود جميع المواضيع متاحة للحجز.\n\nلا يمكن التراجع عن هذا الإجراء.`,
    confirmLabel: 'حذف جميع الحجوزات',
    danger: true,
  });
  if (!confirmed) return;

  const result = await state.storage.resetRoundBookings(round.id);
  if (result.ok) {
    delete state.myBookings[round.id];
    saveMyBookings();
    showToast('تم إعادة تعيين حجوزات الجولة.', 'success');
  } else {
    showToast(reasonMessage(result.reason), 'error');
  }
}

async function handleDeleteRound() {
  const round = getViewedRound();
  if (!round) return;
  if (!state.storage || typeof state.storage.deleteRound !== 'function') {
    showToast(reasonMessage('UNKNOWN_ERROR'), 'error');
    return;
  }

  const roundId = round.id;
  const roundTitle = round.title || 'بدون عنوان';
  const roundCourse = round.course || '—';
  const stats = getStats(getRoundItems(round, state.bookings));

  const confirmed = await askConfirm({
    title: 'حذف الجولة نهائيًا',
    message: `سيتم حذف الجولة «${roundTitle}» نهائيًا.\n\nالمادة: ${roundCourse}\nعدد الحجوزات الحالية: ${stats.booked}\nعدد المواضيع: ${stats.total}\n\nسيتم حذف الجولة وجميع حجوزاتها من قاعدة البيانات. لا يمكن التراجع عن هذا الإجراء.`,
    confirmLabel: '🗑️ حذف الجولة نهائيًا',
    danger: true,
  });
  if (!confirmed) return;

  try {
    const result = await state.storage.deleteRound(roundId);
    if (!result.ok) {
      showToast(reasonMessage(result.reason), 'error');
      return;
    }

    // Remove this round's stored receipt/banner entry from localStorage.
    if (hasOwn(state.myBookings, roundId)) {
      delete state.myBookings[roundId];
      saveMyBookings();
    }

    // Optimistically apply the deletion locally in case realtime subscription
    // callbacks arrive after the adapter resolves; later updates are idempotent.
    if (hasOwn(state.roundsMeta, roundId)) {
      const remainingMeta = { ...state.roundsMeta };
      delete remainingMeta[roundId];
      state.roundsMeta = remainingMeta;

      if (state.activeRoundId === roundId) {
        state.activeRoundId = fallbackRoundId();
      }
      if (state.bookingsRoundId === roundId) {
        state.bookings = {};
        state.bookingsLoaded = false;
      }

      reconcileViewedRound();
      renderAll();
    } else {
      if (state.viewedRoundId === roundId) reconcileViewedRound();
      renderAll();
    }

    showToast(`تم حذف الجولة «${roundTitle}» نهائيًا.`, 'success');
  } catch (error) {
    console.error('Round deletion failed:', error);
    showToast(reasonMessage('UNKNOWN_ERROR'), 'error');
  }
}

async function handleCancelBooking(topicId) {
  const round = getViewedRound();
  if (!round) return;

  const item = getRoundItems(round, state.bookings).find((entry) => entry.topicId === topicId);
  if (!item || !item.booked) {
    showToast(reasonMessage('BOOKING_NOT_FOUND'), 'warning');
    return;
  }

  const studentsText = item.booking.students.length > 0 ? item.booking.students.join('، ') : '—';
  const confirmed = await askConfirm({
    title: 'إلغاء حجز الموضوع',
    message: `هل أنت متأكد من إلغاء حجز الموضوع رقم (${item.number}):\n«${item.title || 'بدون عنوان'}»؟\n\nسيتم حذف أسماء الطلاب (${studentsText}) وإتاحة الموضوع للحجز مرة أخرى.`,
    confirmLabel: 'إلغاء الحجز',
    danger: true,
  });
  if (!confirmed) return;

  const result = await state.storage.cancelBooking(round.id, topicId);
  if (result.ok) {
    const receipt = getMyReceipt(round.id);
    if (receipt && receipt.topicId === topicId) {
      delete state.myBookings[round.id];
      saveMyBookings();
    }
    showToast('تم إلغاء الحجز وإتاحة الموضوع.', 'success');
  } else {
    showToast(reasonMessage(result.reason), 'error');
  }
}

async function handleSignOut() {
  if (!state.storage) return;
  const result = await state.storage.signOutAdmin();
  if (result.ok) showToast('تم تسجيل الخروج بنجاح.', 'success');
  else showToast(reasonMessage(result.reason), 'error');
}

// ---------------------------------------------------------------------------
// Admin login modal
// ---------------------------------------------------------------------------

function openLoginModal() {
  els.loginError.hidden = true;
  els.loginError.textContent = '';
  els.loginPassword.value = '';
  els.demoLoginNote.hidden = false;
  els.demoLoginNote.textContent =
    state.mode === 'demo'
      ? 'وضع تجريبي محلي: يمكنك الدخول بأي بريد إلكتروني صالح وأي كلمة مرور غير فارغة. لا تُرسل هذه البيانات إلى أي خادم.'
      : 'سجّل الدخول باستخدام بريد وكلمة مرور حساب المشرف المُعتمد في Firebase.';
  openModal('loginModal');
  focusLater(els.loginEmail);
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  if (state.loginSubmitting) return;
  if (!state.storage) return;

  hideFormError(els.loginError);

  const email = els.loginEmail.value.trim();
  const password = els.loginPassword.value;

  if (!email) {
    showFormError(els.loginError, 'يرجى إدخال البريد الإلكتروني.');
    focusLater(els.loginEmail);
    return;
  }
  if (!password) {
    showFormError(els.loginError, reasonMessage('MISSING_PASSWORD'));
    focusLater(els.loginPassword);
    return;
  }

  state.loginSubmitting = true;
  setButtonBusy(els.loginSubmitBtn, true, 'جارٍ الدخول...', 'دخول');
  els.loginCancelBtn.disabled = true;
  els.loginModalClose.disabled = true;

  try {
    const result = await state.storage.signInAdmin(email, password);
    if (!result.ok) {
      showFormError(els.loginError, reasonMessage(result.reason));
      return;
    }
    els.loginPassword.value = '';
    closeModal('loginModal');
    showToast(`مرحبًا ${(result.user && result.user.email) || email} — تم تسجيل الدخول كمشرف.`, 'success');
  } catch (error) {
    console.error('Admin sign-in failed:', error);
    showFormError(els.loginError, reasonMessage('AUTH_ERROR'));
  } finally {
    state.loginSubmitting = false;
    setButtonBusy(els.loginSubmitBtn, false, 'جارٍ الدخول...', 'دخول');
    els.loginCancelBtn.disabled = false;
    els.loginModalClose.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Create new round modal + smart bulk preview
// ---------------------------------------------------------------------------

function updateBulkPreview() {
  const topics = parseBulkTopics(els.newRoundTopicsInput.value);
  els.bulkPreviewList.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (const topic of topics) fragment.append(makeEl('li', '', topic));
  els.bulkPreviewList.append(fragment);
  els.bulkPreviewCount.textContent = topicsCountLabel(topics.length);
  els.bulkPreviewEmpty.hidden = topics.length > 0;
}

function syncNoteRequiredCheckbox() {
  const allow = els.newRoundAllowNote.checked;
  if (!allow) els.newRoundNoteRequired.checked = false;
  els.newRoundNoteRequired.disabled = !allow;
}

function openNewRoundModal() {
  if (!isAdmin()) {
    showToast('يجب تسجيل الدخول كمشرف لإنشاء جولة جديدة.', 'warning');
    return;
  }

  els.newRoundForm.reset();
  els.newRoundTeamSize.value = '3';
  els.newRoundAllowNote.checked = true;
  els.newRoundNoteRequired.checked = false;
  els.newRoundNoteRequired.disabled = false;
  els.newRoundSetActive.checked = true;
  hideFormError(els.newRoundError);
  updateBulkPreview();

  openModal('newRoundModal');
  focusLater(els.newRoundTitle);
}

function closeNewRoundModal() {
  if (state.newRoundSubmitting) return;
  closeModal('newRoundModal');
}

async function handleNewRoundSubmit(event) {
  event.preventDefault();
  if (state.newRoundSubmitting) return;
  if (!isAdmin()) {
    showFormError(els.newRoundError, reasonMessage('PERMISSION_DENIED'));
    return;
  }

  hideFormError(els.newRoundError);

  const title = cleanName(els.newRoundTitle.value);
  const course = cleanName(els.newRoundCourse.value);
  const teamSize = Number(els.newRoundTeamSize.value);
  const allowNote = els.newRoundAllowNote.checked === true;
  const noteRequired = allowNote && els.newRoundNoteRequired.checked === true;
  const setAsActive = els.newRoundSetActive.checked === true;
  const topics = parseBulkTopics(els.newRoundTopicsInput.value);

  if (!title) {
    showFormError(els.newRoundError, 'يرجى إدخال عنوان الجولة.');
    focusLater(els.newRoundTitle);
    return;
  }
  if (!course) {
    showFormError(els.newRoundError, 'يرجى إدخال اسم المادة.');
    focusLater(els.newRoundCourse);
    return;
  }
  if (!Number.isInteger(teamSize) || teamSize < 1 || teamSize > 6) {
    showFormError(els.newRoundError, 'حجم الفريق يجب أن يكون عددًا صحيحًا بين 1 و 6.');
    focusLater(els.newRoundTeamSize);
    return;
  }
  if (topics.length === 0) {
    showFormError(els.newRoundError, 'لم يتم التعرف على أي موضوع. الصق قائمة المواضيع (موضوع واحد في كل سطر) ثم حاول مرة أخرى.');
    focusLater(els.newRoundTopicsInput);
    return;
  }

  state.newRoundSubmitting = true;
  setButtonBusy(els.newRoundSubmitBtn, true, 'جارٍ إنشاء الجولة...', 'إنشاء الجولة');
  els.newRoundCancelBtn.disabled = true;
  els.newRoundModalClose.disabled = true;

  const previousFollow = state.followActive;
  if (setAsActive) state.followActive = true;

  try {
    const result = await state.storage.createRound(
      { title, course, teamSize, allowNote, noteRequired, topics },
      setAsActive,
    );

    if (!result.ok) {
      if (setAsActive) state.followActive = previousFollow;
      showFormError(els.newRoundError, reasonMessage(result.reason));
      return;
    }

    closeModal('newRoundModal');
    showToast(
      `تم إنشاء الجولة «${(result.round && result.round.title) || title}» بنجاح${setAsActive ? ' وتعيينها كجولة نشطة' : ''}.`,
      'success',
    );
  } catch (error) {
    console.error('Round creation failed:', error);
    if (setAsActive) state.followActive = previousFollow;
    showFormError(els.newRoundError, reasonMessage('UNKNOWN_ERROR'));
  } finally {
    state.newRoundSubmitting = false;
    setButtonBusy(els.newRoundSubmitBtn, false, 'جارٍ إنشاء الجولة...', 'إنشاء الجولة');
    els.newRoundCancelBtn.disabled = false;
    els.newRoundModalClose.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

function handleRoundSelection() {
  const id = els.roundSwitcher.value;
  if (!id || !hasOwn(state.roundsMeta, id)) {
    renderAll();
    return;
  }

  state.followActive = id === state.activeRoundId;
  if (id !== state.viewedRoundId) {
    switchViewedRound(id);
  } else {
    renderAll();
  }
}

function handleKeydown(event) {
  if (event.key !== 'Escape') return;

  if (!els.confirmModal.hidden) {
    event.preventDefault();
    resolveConfirm(false);
    return;
  }
  if (!els.bookingModal.hidden) {
    if (!state.bookingSubmitting) {
      event.preventDefault();
      closeBookingModal();
    }
    return;
  }
  if (!els.receiptModal.hidden) {
    event.preventDefault();
    closeReceiptModal();
    return;
  }
  if (!els.loginModal.hidden) {
    if (!state.loginSubmitting) {
      event.preventDefault();
      closeModal('loginModal');
    }
    return;
  }
  if (!els.newRoundModal.hidden) {
    if (!state.newRoundSubmitting) {
      event.preventDefault();
      closeModal('newRoundModal');
    }
  }
}

function bindEvents() {
  // Theme and view mode.
  els.themeToggle.addEventListener('click', () => {
    setTheme(state.theme === 'dark' ? 'light' : 'dark');
  });
  els.viewToggleCards.addEventListener('click', () => setViewMode('cards'));
  els.viewToggleTable.addEventListener('click', () => setViewMode('table'));

  // Auth.
  els.authBtn.addEventListener('click', () => {
    if (state.user) void handleSignOut();
    else openLoginModal();
  });
  els.adminSignOutBtn.addEventListener('click', () => {
    void handleSignOut();
  });

  // Banners.
  els.myBookingViewBtn.addEventListener('click', openMyBookingReceipt);
  els.retryInitBtn.addEventListener('click', () => {
    void initializeStorage();
  });

  // Round selection.
  els.roundSwitcher.addEventListener('change', handleRoundSelection);

  // Search & filters.
  els.searchInput.addEventListener('input', () => {
    state.search = els.searchInput.value;
    renderBookings();
  });
  els.searchClearBtn.addEventListener('click', () => {
    els.searchInput.value = '';
    state.search = '';
    renderBookings();
    focusLater(els.searchInput);
  });
  for (const [button, filter] of [
    [els.filterAll, 'all'],
    [els.filterAvailable, 'available'],
    [els.filterBooked, 'booked'],
  ]) {
    button.addEventListener('click', () => {
      state.filter = filter;
      renderBookings();
    });
  }
  els.clearFiltersBtn.addEventListener('click', clearFilters);

  // Admin toolbar.
  els.adminNewRoundBtn.addEventListener('click', openNewRoundModal);
  els.adminLockBtn.addEventListener('click', () => {
    void handleToggleLock();
  });
  els.adminArchiveBtn.addEventListener('click', () => {
    void handleToggleArchive();
  });
  els.adminSetActiveBtn.addEventListener('click', () => {
    void handleSetActiveRound();
  });
  els.adminExportBtn.addEventListener('click', handleExportExcel);
  els.adminPrintBtn.addEventListener('click', handlePrint);
  els.adminCopyListBtn.addEventListener('click', () => {
    void handleCopyList();
  });
  els.adminResetBtn.addEventListener('click', () => {
    void handleResetRound();
  });
  els.adminDeleteRoundBtn.addEventListener('click', () => {
    void handleDeleteRound();
  });

  // Booking modal.
  els.bookingForm.addEventListener('submit', handleBookingFormSubmit);
  els.bookingEditBtn.addEventListener('click', handleBookingEdit);
  els.bookingConfirmBtn.addEventListener('click', () => {
    void handleBookingConfirm();
  });
  els.bookingCancelBtn.addEventListener('click', closeBookingModal);
  els.bookingModalClose.addEventListener('click', closeBookingModal);
  els.bookingModal.addEventListener('click', (event) => {
    if (event.target === els.bookingModal) closeBookingModal();
  });

  // Receipt modal.
  els.copyReceiptBtn.addEventListener('click', () => {
    void handleCopyReceipt();
  });
  els.receiptCloseBtn.addEventListener('click', closeReceiptModal);
  els.receiptModalClose.addEventListener('click', closeReceiptModal);
  els.receiptModal.addEventListener('click', (event) => {
    if (event.target === els.receiptModal) closeReceiptModal();
  });

  // Login modal.
  els.loginForm.addEventListener('submit', handleLoginSubmit);
  els.loginCancelBtn.addEventListener('click', () => {
    if (!state.loginSubmitting) closeModal('loginModal');
  });
  els.loginModalClose.addEventListener('click', () => {
    if (!state.loginSubmitting) closeModal('loginModal');
  });
  els.loginModal.addEventListener('click', (event) => {
    if (event.target === els.loginModal && !state.loginSubmitting) closeModal('loginModal');
  });
  for (const input of [els.loginEmail, els.loginPassword]) {
    input.addEventListener('input', () => hideFormError(els.loginError));
  }

  // New round modal.
  els.newRoundForm.addEventListener('submit', handleNewRoundSubmit);
  els.newRoundTopicsInput.addEventListener('input', updateBulkPreview);
  els.newRoundAllowNote.addEventListener('change', syncNoteRequiredCheckbox);
  els.newRoundCancelBtn.addEventListener('click', closeNewRoundModal);
  els.newRoundModalClose.addEventListener('click', closeNewRoundModal);
  els.newRoundModal.addEventListener('click', (event) => {
    if (event.target === els.newRoundModal && !state.newRoundSubmitting) closeModal('newRoundModal');
  });

  // Confirm modal.
  els.confirmAcceptBtn.addEventListener('click', () => resolveConfirm(true));
  els.confirmCancelBtn.addEventListener('click', () => resolveConfirm(false));
  els.confirmModalClose.addEventListener('click', () => resolveConfirm(false));
  els.confirmModal.addEventListener('click', (event) => {
    if (event.target === els.confirmModal) resolveConfirm(false);
  });

  document.addEventListener('keydown', handleKeydown);
  window.addEventListener('beforeprint', renderPrintArea);
  window.addEventListener('beforeunload', cleanup);
}

function cleanup() {
  detachSubscriptions();
  if (state.storage && typeof state.storage.dispose === 'function') {
    try {
      state.storage.dispose();
    } catch (error) {
      // Ignore teardown errors during page unload.
    }
  }
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

function collectElements() {
  const missing = [];
  for (const id of ELEMENT_IDS) {
    const node = document.getElementById(id);
    if (node) els[id] = node;
    else missing.push(id);
  }
  if (missing.length > 0) {
    throw new Error(`Missing required DOM elements: ${missing.join(', ')}`);
  }
}

function showInitError(message) {
  els.appErrorBanner.hidden = false;
  els.appErrorText.textContent = message;

  els.roundInfoSection.hidden = true;
  els.adminToolbar.hidden = true;
  els.bookingsSection.hidden = true;
  showEmptyState('⚠️', 'تعذر تحميل البيانات', 'تحقق من اتصالك بالإنترنت ثم اضغط «إعادة المحاولة».');
}

async function initializeStorage() {
  if (state.initializing) return;
  state.initializing = true;
  els.appErrorBanner.hidden = true;

  try {
    if (!state.storage) {
      state.storage = createStorageService(FIREBASE);
      state.mode = state.storage.mode;
      renderModeBadge();
    }

    if (state.mode === 'firebase') els.appLoading.hidden = false;
    await state.storage.ready();

    state.initialized = true;
    attachSubscriptions();
    els.appErrorBanner.hidden = true;
    renderAll();
  } catch (error) {
    console.error('Storage initialization failed:', error);
    state.initialized = false;
    showInitError('تعذر الاتصال بخدمة البيانات. تحقق من اتصالك بالإنترنت ثم أعد المحاولة.');
  } finally {
    state.initializing = false;
    els.appLoading.hidden = true;
  }
}

async function boot() {
  collectElements();
  fillStaticConfig();
  renderModeBadge();

  state.theme = normalizeTheme(safeGetLocal(LOCAL_KEYS.theme));
  setTheme(state.theme, { persist: false });

  state.viewMode = normalizeViewMode(safeGetLocal(LOCAL_KEYS.viewMode));
  setViewMode(state.viewMode, { persist: false });

  state.myBookings = loadMyBookings();

  bindEvents();
  renderAuthUI();
  renderAll();

  await initializeStorage();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void boot();
  });
} else {
  void boot();
}