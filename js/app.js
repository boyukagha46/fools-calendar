import {
  DICT,
  formatFullDate,
  formatMoney,
  formatShortDate,
  getCategoryLabel,
  getTemplateDisplayTitle,
  t,
} from './i18n.js';
import {
  CATEGORIES,
  computeDailyLimit,
  computeDateSnapshot,
  computeTodayProgressAndForecast,
  createEmptyDay,
  evaluateExpression,
  generateId,
  generateSyncKey,
  getBalanceBreakdown,
  getCategoriesForType,
  getDaySummary,
  getExpenseBadgeStyle,
  getIncomeBadgeStyle,
  getMonthAnalytics,
  getMonthGrid,
  getMonthTotals,
  getReservedAmountForDate,
  getTodayKey,
  isDayRecordEmpty,
  isSimpleExpression,
  mergeStates,
  normalizeCategory,
  normalizeDeletedDays,
  normalizeQuickTemplates,
  normalizeReservedHistory,
  parseAmount,
  parseDateKey,
  removeReservedHistoryEntry,
  round2,
  shiftDateKey,
  upsertReservedHistory,
} from './logic.js';
import {
  exportStateAsJson,
  importStateFromFile,
  isSyncConfigured,
  loadLocalState,
  loadSyncConfig,
  saveLocalState,
  saveSyncConfig,
  syncWithSupabase,
} from './storage.js';

const $ = (id) => document.getElementById(id);

// App state
let todayKey = getTodayKey();
let selectedDateKey = todayKey;
let state = loadLocalState(todayKey);
let syncConfig = loadSyncConfig();
let syncTimer = null;
let syncInFlight = false;
let syncQueued = false;
let hasPendingSync = false;
let lastAutoPullAt = 0;

// Ensure daily limit exists and rolls over on new calendar day
state.dailyLimit = computeDailyLimit(state, todayKey, { force: false });
saveLocalState(state);

const now = new Date();
let viewYear = now.getFullYear();
let viewMonth = now.getMonth();

// Modal UI state
let activeDayKey = null;
let activeTab = 'quick';
let quickType = 'expense';
let itemType = 'expense';
let itemCategory = 'food';
let lastExpenseCategory = 'food';
let editingItemId = null;
let lastAddedItemId = null;

// Calculator state
let calcExpr = '';
let calcResultText = '0';
let calcHasError = false;
let calcEvaluated = false;

const modalCloseTimers = new WeakMap();

function lang() {
  return state.lang === 'en' ? 'en' : 'ru';
}

function persist({ triggerSync = true } = {}) {
  state.updatedAt = new Date().toISOString();
  saveLocalState(state);
  if (triggerSync && syncConfig.autoSync && isSyncConfigured(syncConfig)) {
    hasPendingSync = true;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      runSync({ silent: true });
    }, 450);
  }
}

function cloneDay(dateKey) {
  const existing = state.days[dateKey];
  if (!existing) return null;
  return JSON.parse(JSON.stringify(existing));
}

function showToast(message, { undoAction = null, duration = 2800 } = {}) {
  const container = $('toastContainer');
  const toast = document.createElement('div');
  toast.className = 'toast';

  const msg = document.createElement('span');
  msg.textContent = message;
  toast.appendChild(msg);

  let timer = null;
  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    clearTimeout(timer);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      toast.remove();
      return;
    }
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 180);
  };

  if (undoAction) {
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'toast-undo';
    undoBtn.textContent = t(lang(), 'cancel');
    undoBtn.addEventListener('click', () => {
      dismiss();
      undoAction();
    });
    toast.appendChild(undoBtn);

    const progress = document.createElement('div');
    progress.className = 'toast-progress';
    progress.style.animationDuration = `${duration}ms`;
    toast.appendChild(progress);
  }

  container.appendChild(toast);
  timer = setTimeout(dismiss, duration);
}

// Animated modal open/close helpers
function animateOpenModal(backdrop) {
  const pending = modalCloseTimers.get(backdrop);
  if (pending) {
    clearTimeout(pending);
    modalCloseTimers.delete(backdrop);
  }
  backdrop.hidden = false;
  backdrop.classList.remove('is-closing');
  // Force reflow so transition runs from initial state
  void backdrop.offsetWidth;
  backdrop.classList.add('is-open');
}

function animateCloseModal(backdrop, onDone = null) {
  if (backdrop.hidden) return;
  const pending = modalCloseTimers.get(backdrop);
  if (pending) clearTimeout(pending);
  backdrop.classList.remove('is-open');
  backdrop.classList.add('is-closing');
  const timer = setTimeout(() => {
    modalCloseTimers.delete(backdrop);
    backdrop.hidden = true;
    backdrop.classList.remove('is-closing');
    if (onDone) onDone();
  }, 220);
  modalCloseTimers.set(backdrop, timer);
}

// Mobile bottom-sheet swipe-down-to-close gesture
function attachSheetSwipeToClose(backdrop, closeFn) {
  const modal = backdrop?.querySelector('.modal');
  if (!backdrop || !modal) return;

  let startY = 0;
  let startX = 0;
  let startTime = 0;
  let currentDy = 0;
  let dragging = false;
  let lockedOut = false;
  let startedInHeader = false;
  let scrollArea = null;

  const isMobileSheet = () => window.matchMedia('(max-width: 640px)').matches;

  modal.addEventListener('touchstart', (e) => {
    if (!isMobileSheet() || backdrop.hidden || e.touches.length !== 1) return;
    const target = e.target;
    startedInHeader = Boolean(target?.closest?.('.modal-top'));
    if (!startedInHeader && target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
      lockedOut = true;
      return;
    }
    scrollArea = startedInHeader ? null : (target?.closest?.('.modal-scroll-area') || null);
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    startTime = Date.now();
    currentDy = 0;
    dragging = false;
    lockedOut = false;
  }, { passive: true });

  modal.addEventListener('touchmove', (e) => {
    if (lockedOut || !isMobileSheet() || backdrop.hidden || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    const dx = e.touches[0].clientX - startX;

    if (!dragging) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) * 1.2) {
        lockedOut = true;
        return;
      }
      if (!startedInHeader && scrollArea && scrollArea.scrollTop > 0) {
        lockedOut = true;
        return;
      }
      dragging = true;
      backdrop.classList.add('is-dragging');
    }

    if (e.cancelable) e.preventDefault();
    currentDy = Math.max(0, dy);
    modal.style.transform = `translateY(${currentDy}px)`;
    const progress = Math.min(1, currentDy / Math.max(240, modal.offsetHeight * 0.7));
    backdrop.style.opacity = String(Math.max(0.15, 1 - progress * 0.85));
  }, { passive: false });

  const finishGesture = () => {
    if (!dragging) {
      lockedOut = false;
      return;
    }
    dragging = false;
    lockedOut = false;

    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = currentDy / elapsed;
    const shouldClose = currentDy >= 90 || (currentDy >= 36 && velocity >= 0.45);

    backdrop.classList.remove('is-dragging');
    void modal.offsetWidth;
    modal.style.transform = '';
    backdrop.style.opacity = '';
    currentDy = 0;

    if (shouldClose) {
      closeFn();
    }
  };

  modal.addEventListener('touchend', finishGesture, { passive: true });
  modal.addEventListener('touchcancel', finishGesture, { passive: true });
}

// Rendering
function renderStaticLabels() {
  const l = lang();
  document.documentElement.lang = l;
  document.title = t(l, 'appTitle');
  $('langBtn').textContent = l.toUpperCase();
  $('statsBtn').setAttribute('aria-label', t(l, 'statsTitle'));
  $('statsBtn').title = t(l, 'statsTitle');
  $('calcBtn').setAttribute('aria-label', t(l, 'calculator'));
  $('calcBtn').title = t(l, 'calculator');
  $('settingsBtn').setAttribute('aria-label', t(l, 'settings'));

  $('balanceLabel').textContent = t(l, 'balance');
  $('incomeMonthLabel').textContent = t(l, 'incomeMonth');
  $('spentMonthLabel').textContent = t(l, 'spentMonth');
  $('dailyLimitLabel').textContent = t(l, 'dailyLimit');
  $('resetTodayBtn').setAttribute('aria-label', t(l, 'resetToToday'));
  $('resetTodayBtn').title = t(l, 'resetToToday');
  $('openSelectedDayBtn').setAttribute('aria-label', t(l, 'openDay'));
  $('openSelectedDayBtn').title = t(l, 'openDay');
  $('openSelectedDayLabel').textContent = t(l, 'openDay');
  $('reserveQuickBtn').title = t(l, 'reservedInputLabel');
  $('refreshLimitBtn').title = `${t(l, 'refreshBalance')} / ${t(l, 'refreshLimitBtn')}`;

  // Day modal
  $('tabQuickBtn').textContent = t(l, 'modeQuick');
  $('tabDetailBtn').textContent = t(l, 'modeDetail');
  $('quickTypeExpense').textContent = `− ${t(l, 'expense')}`;
  $('quickTypeIncome').textContent = `+ ${t(l, 'income')}`;
  $('quickAmountInput').placeholder = t(l, 'amountPlaceholder');
  $('quickAmountInput').title = t(l, 'quickHint');
  $('quickSaveBtn').textContent = t(l, 'save');
  $('quickClearBtn').textContent = t(l, 'clear');

  $('itemTypeExpense').textContent = `− ${t(l, 'expense')}`;
  $('itemTypeIncome').textContent = `+ ${t(l, 'income')}`;
  $('itemTitleInput').placeholder = t(l, 'itemTitlePlaceholder');
  $('itemAmountInput').placeholder = t(l, 'amountPlaceholder');
  $('itemSubmitBtn').textContent = editingItemId ? t(l, 'updateItem') : t(l, 'addItem');
  $('itemCancelEditBtn').textContent = t(l, 'cancel');

  // Calculator modal
  $('calcModalTitle').textContent = t(l, 'calculator');
  $('calcCopyBtn').textContent = t(l, 'copy');

  // Settings modal
  $('settingsModalTitle').textContent = t(l, 'settingsTitle');
  $('settingsBalanceTitle').textContent = t(l, 'settingsBalanceSection');
  $('balanceInputLabel').textContent = t(l, 'currentBalanceInput');
  $('applyBalanceBtn').textContent = t(l, 'applyBalance');
  $('settingsBalanceHint').textContent = t(l, 'settingsBalanceHint');
  $('reserveInputLabel').textContent = t(l, 'reservedInputLabel');
  $('reserveDateInput').setAttribute('aria-label', t(l, 'reserveDateLabel'));
  $('reserveDateInput').title = t(l, 'reserveDateLabel');
  $('applyReserveBtn').textContent = t(l, 'applyReserve');
  $('settingsReserveHint').textContent = t(l, 'reservedHint');
  renderReserveHistoryList();
  $('settingsTemplatesTitle').textContent = t(l, 'settingsTemplatesSection');
  $('templateTitleInput').placeholder = t(l, 'templateTitlePlaceholder');
  $('addTemplateBtn').textContent = t(l, 'addTemplate');
  $('templateCategorySelect').setAttribute('aria-label', t(l, 'category'));
  renderTemplateCategoryOptions();
  renderSettingsTemplatesList();
  $('settingsDataTitle').textContent = t(l, 'settingsDataSection');
  $('exportJsonBtn').textContent = t(l, 'exportJson');
  $('importJsonBtn').textContent = t(l, 'importJson');
  $('settingsSyncTitle').textContent = t(l, 'settingsSyncSection');
  $('supabaseUrlLabel').textContent = t(l, 'supabaseUrl');
  $('supabaseKeyLabel').textContent = t(l, 'supabaseKey');
  $('syncKeyLabel').textContent = t(l, 'syncKey');
  $('generateKeyBtn').textContent = t(l, 'generateKey');
  $('copyKeyBtn').textContent = t(l, 'copyKey');
  $('autoSyncLabel').textContent = t(l, 'autoSync');
  $('saveSyncBtn').textContent = t(l, 'saveSync');
  $('syncNowBtn').textContent = t(l, 'syncNow');
  $('syncSetupNote').textContent = t(l, 'syncSetupNote');

  renderSyncStatus();
  renderCalculatorDisplay();
}

function renderWeekdays() {
  const row = $('weekdaysRow');
  row.innerHTML = '';
  for (const name of DICT[lang()].weekdays) {
    const el = document.createElement('div');
    el.className = 'weekday';
    el.textContent = name;
    row.appendChild(el);
  }
}

function renderCalendar(direction = null) {
  const l = lang();
  const monthName = DICT[l].months[viewMonth];
  $('monthTitle').textContent = `${monthName} ${viewYear}`;

  const grid = $('calendarGrid');
  grid.classList.remove('slide-next', 'slide-prev');
  grid.innerHTML = '';

  const cells = getMonthGrid(viewYear, viewMonth, todayKey);
  for (const cell of cells) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'day-cell';
    if (!cell.inCurrentMonth) btn.classList.add('outside');
    if (cell.isToday) btn.classList.add('today');
    const isSelected = cell.key === selectedDateKey && selectedDateKey !== todayKey;
    if (isSelected) btn.classList.add('selected');
    btn.setAttribute('aria-pressed', String(cell.key === selectedDateKey));
    btn.setAttribute('aria-label', formatFullDate(cell.key, l));
    btn.addEventListener('click', () => handleDayCellClick(cell.key));

    const num = document.createElement('span');
    num.className = 'day-num num';
    num.textContent = String(cell.day);
    btn.appendChild(num);

    const summary = getDaySummary(state.days[cell.key]);
    if (summary.totalIncome > 0 || summary.totalExpense > 0) {
      const amounts = document.createElement('div');
      amounts.className = 'day-amounts num';

      if (summary.totalIncome > 0) {
        const inc = document.createElement('span');
        const badge = getIncomeBadgeStyle(summary.totalIncome);
        inc.className = 'day-amount';
        inc.style.backgroundColor = badge.bg;
        inc.style.color = badge.text;
        inc.textContent = formatMoney(summary.totalIncome, { signed: true, showSymbol: false, compact: true });
        amounts.appendChild(inc);
      }

      if (summary.totalExpense > 0) {
        const exp = document.createElement('span');
        const badge = getExpenseBadgeStyle(summary.totalExpense);
        exp.className = 'day-amount';
        exp.style.backgroundColor = badge.bg;
        exp.style.color = badge.text;
        exp.textContent = formatMoney(-summary.totalExpense, { signed: true, showSymbol: false, compact: true });
        amounts.appendChild(exp);
      }

      btn.appendChild(amounts);
    }

    grid.appendChild(btn);
  }

  if (direction === 'next' || direction === 'prev') {
    void grid.offsetWidth;
    grid.classList.add(direction === 'next' ? 'slide-next' : 'slide-prev');
  }
}

function renderSummaryBar() {
  const l = lang();
  const isSnapshot = Boolean(selectedDateKey && selectedDateKey !== todayKey);
  const snapshot = isSnapshot ? computeDateSnapshot(state, selectedDateKey) : null;

  if (!isSnapshot) {
    state.dailyLimit = computeDailyLimit(state, todayKey, { force: false });
  }

  const currentBalance = isSnapshot
    ? snapshot.balance
    : getBalanceBreakdown(state, todayKey).currentBalance;
  const monthTotals = isSnapshot
    ? snapshot.monthTotals
    : getMonthTotals(state.days, viewYear, viewMonth);
  const activeLimit = isSnapshot ? snapshot.dailyLimit : state.dailyLimit;
  const progress = isSnapshot
    ? snapshot.progress
    : computeTodayProgressAndForecast(state, todayKey);

  $('summaryBar').classList.toggle('is-snapshot', isSnapshot);
  const snapshotControls = $('snapshotControls');
  const resetTodayBtn = $('resetTodayBtn');
  const openSelectedDayBtn = $('openSelectedDayBtn');
  if (isSnapshot) {
    const shortDate = formatShortDate(selectedDateKey, l);
    const displayDate = l === 'ru' && !shortDate.endsWith('мая') ? `${shortDate}.` : shortDate;
    $('snapshotDateText').textContent = t(l, 'snapshotAsOf', { date: displayDate });
    snapshotControls.classList.remove('is-hidden');
    snapshotControls.setAttribute('aria-hidden', 'false');
    resetTodayBtn.tabIndex = 0;
    openSelectedDayBtn.tabIndex = 0;
  } else {
    snapshotControls.classList.add('is-hidden');
    snapshotControls.setAttribute('aria-hidden', 'true');
    resetTodayBtn.tabIndex = -1;
    openSelectedDayBtn.tabIndex = -1;
  }

  $('balanceValue').textContent = formatMoney(currentBalance);
  $('incomeMonthValue').textContent = formatMoney(monthTotals.income, { signed: true });
  $('spentMonthValue').textContent = monthTotals.expense > 0
    ? formatMoney(-monthTotals.expense, { signed: true })
    : formatMoney(0);

  const limitEl = $('dailyLimitValue');
  const activeDateKey = isSnapshot ? selectedDateKey : todayKey;
  const reserved = getReservedAmountForDate(state, activeDateKey);
  const limitAmount = Math.max(0, round2(Number(activeLimit.amount) || 0));
  limitEl.textContent = reserved > 0
    ? `${limitAmount.toFixed(2)} ₼`
    : formatMoney(limitAmount);
  limitEl.classList.toggle('negative', activeLimit.amount < 0 && reserved === 0);

  const basisVal = typeof activeLimit.basis === 'number'
    ? activeLimit.basis
    : round2(limitAmount * activeLimit.remainingDays);
  const lockedReserved = typeof activeLimit.reserved === 'number'
    ? activeLimit.reserved
    : reserved;

  const hintEl = $('dailyLimitHint');
  hintEl.className = 'summary-hint num';
  if (lockedReserved > 0) {
    const availableVal = typeof activeLimit.available === 'number'
      ? Math.max(0, round2(activeLimit.available))
      : Math.max(0, round2(basisVal - lockedReserved));
    hintEl.textContent = availableVal > 0
      ? t(l, 'dailyLimitReservedFormula', {
          available: availableVal.toFixed(2),
          remaining: activeLimit.remainingDays,
        })
      : t(l, 'dailyLimitAvailableZero');
  } else {
    hintEl.textContent = t(l, 'dailyLimitFormula', {
      basis: formatMoney(basisVal),
      remaining: activeLimit.remainingDays,
    });
  }

  const reservedBtn = $('reservedSummaryBtn');
  if (reserved > 0) {
    reservedBtn.textContent = `${t(l, 'reservedLabel')}: ${reserved.toFixed(2)} ₼`;
    reservedBtn.classList.remove('is-hidden');
    reservedBtn.setAttribute('aria-hidden', 'false');
    reservedBtn.tabIndex = 0;
  } else {
    reservedBtn.classList.add('is-hidden');
    reservedBtn.setAttribute('aria-hidden', 'true');
    reservedBtn.tabIndex = -1;
  }

  // Daily progress bar & live forecast for next day
  const fillEl = $('dailyProgressFill');
  fillEl.style.width = `${progress.percent}%`;
  fillEl.className = `daily-progress-fill is-${progress.status}`;
  $('dailyProgressTrack').setAttribute('aria-valuenow', String(progress.percent));
  $('dailyProgressText').textContent = `${progress.spentToday.toFixed(2)} / ${progress.dailyLimit.toFixed(2)} ₼`;

  const forecastEl = $('tomorrowForecast');
  if (progress.remainingAfterToday > 0 && progress.tomorrowLimit !== null) {
    forecastEl.classList.toggle('is-over', progress.isOverLimit);
    forecastEl.textContent = t(l, isSnapshot ? 'forecastNextDay' : 'forecastTomorrow', {
      amount: progress.tomorrowLimit.toFixed(2),
      days: progress.remainingAfterToday,
    });
    forecastEl.classList.remove('is-hidden');
    forecastEl.setAttribute('aria-hidden', 'false');
  } else {
    forecastEl.classList.add('is-hidden');
    forecastEl.setAttribute('aria-hidden', 'true');
  }
}

function renderAll() {
  renderStaticLabels();
  renderWeekdays();
  renderCalendar();
  renderQuickTemplatesBar();
  renderSummaryBar();
  if (activeDayKey) renderDayModal();
  if (!$('statsModalBackdrop').hidden) renderStatsModal();
}

// Day Modal logic
function setItemType(nextType) {
  itemType = nextType === 'income' ? 'income' : 'expense';
  if (itemType === 'income') {
    itemCategory = 'income';
  } else {
    const allowed = getCategoriesForType('expense');
    itemCategory = allowed.includes(lastExpenseCategory) ? lastExpenseCategory : 'food';
  }
}

function selectDayInModal(dateKey, { focusQuick = false } = {}) {
  activeDayKey = dateKey;
  editingItemId = null;
  lastAddedItemId = null;
  const record = state.days[dateKey];
  activeTab = (record?.items?.length || 0) > 0 ? 'detail' : 'quick';
  quickType = 'expense';
  setItemType('expense');
  $('itemTitleInput').value = '';
  $('itemAmountInput').value = '';

  syncQuickInputFromState();
  renderDayModal();

  if (focusQuick && activeTab === 'quick') {
    setTimeout(() => $('quickAmountInput').focus(), 120);
  }
}

function openDayModal(dateKey) {
  selectDayInModal(dateKey, { focusQuick: true });
  animateOpenModal($('dayModalBackdrop'));
}

function handleDayCellClick(dateKey) {
  if (selectedDateKey === dateKey) {
    openDayModal(dateKey);
    return;
  }
  selectedDateKey = dateKey;
  renderCalendar();
  renderSummaryBar();
}

function resetSelectedDateToToday() {
  const d = new Date();
  todayKey = getTodayKey(d);
  selectedDateKey = todayKey;
  const targetYear = d.getFullYear();
  const targetMonth = d.getMonth();
  const prevIdx = viewYear * 12 + viewMonth;
  const nextIdx = targetYear * 12 + targetMonth;
  viewYear = targetYear;
  viewMonth = targetMonth;
  const dir = nextIdx > prevIdx ? 'next' : (nextIdx < prevIdx ? 'prev' : null);
  renderCalendar(dir);
  renderSummaryBar();
}

function navigateDay(deltaDays) {
  if (!activeDayKey) return;
  const nextKey = shiftDateKey(activeDayKey, deltaDays);
  selectedDateKey = nextKey;
  const parsed = parseDateKey(nextKey);
  if (parsed.year !== viewYear || parsed.monthIndex !== viewMonth) {
    viewYear = parsed.year;
    viewMonth = parsed.monthIndex;
    renderCalendar(deltaDays > 0 ? 'next' : 'prev');
  } else {
    renderCalendar();
  }
  renderSummaryBar();
  selectDayInModal(nextKey, { focusQuick: false });
}

function closeDayModal() {
  animateCloseModal($('dayModalBackdrop'), () => {
    activeDayKey = null;
    editingItemId = null;
    lastAddedItemId = null;
  });
}

function syncQuickInputFromState() {
  if (!activeDayKey) return;
  const s = getDaySummary(state.days[activeDayKey]);
  const val = quickType === 'expense' ? s.quickExpense : s.quickIncome;
  $('quickAmountInput').value = val !== null ? String(val) : '';
}

function renderDayModal() {
  if (!activeDayKey) return;
  const l = lang();
  const record = state.days[activeDayKey];
  const s = getDaySummary(record);

  $('dayModalTitle').textContent = formatFullDate(activeDayKey, l);

  // Uniform green/red inside the day modal header
  const totalsEl = $('dayModalTotals');
  totalsEl.innerHTML = '';
  if (s.totalIncome > 0) {
    const sp = document.createElement('span');
    sp.className = 'is-income';
    sp.textContent = formatMoney(s.totalIncome, { signed: true });
    totalsEl.appendChild(sp);
  }
  if (s.totalExpense > 0) {
    const sp = document.createElement('span');
    sp.className = 'is-expense';
    sp.textContent = formatMoney(-s.totalExpense, { signed: true });
    totalsEl.appendChild(sp);
  }

  // Sliding segmented tabs
  $('dayModeTabs').dataset.index = activeTab === 'quick' ? '0' : '1';
  $('tabQuickBtn').classList.toggle('active', activeTab === 'quick');
  $('tabQuickBtn').setAttribute('aria-selected', String(activeTab === 'quick'));
  $('tabDetailBtn').classList.toggle('active', activeTab === 'detail');
  $('tabDetailBtn').setAttribute('aria-selected', String(activeTab === 'detail'));
  $('quickPanel').hidden = activeTab !== 'quick';
  $('detailPanel').hidden = activeTab !== 'detail';

  // Quick sliding toggle
  $('quickTypeToggle').dataset.type = quickType;
  $('quickTypeExpense').classList.toggle('active', quickType === 'expense');
  $('quickTypeIncome').classList.toggle('active', quickType === 'income');
  const currentQuick = quickType === 'expense' ? s.quickExpense : s.quickIncome;
  $('quickClearBtn').hidden = currentQuick === null;

  // Detail sliding toggle
  $('itemTypeToggle').dataset.type = itemType;
  $('itemTypeExpense').classList.toggle('active', itemType === 'expense');
  $('itemTypeIncome').classList.toggle('active', itemType === 'income');
  $('itemSubmitBtn').textContent = editingItemId ? t(l, 'updateItem') : t(l, 'addItem');
  $('itemCancelEditBtn').hidden = !editingItemId;

  // Unallocated banner
  const banner = $('unallocatedBanner');
  banner.innerHTML = '';
  const hasUnalloc = s.unallocatedExpense > 0 || s.unallocatedIncome > 0;
  banner.hidden = !hasUnalloc;
  if (s.unallocatedExpense > 0) {
    const line = document.createElement('div');
    line.className = 'num';
    line.textContent = `${t(l, 'unallocated')} (${t(l, 'expense').toLowerCase()}): ${formatMoney(s.unallocatedExpense)}`;
    banner.appendChild(line);
  }
  if (s.unallocatedIncome > 0) {
    const line = document.createElement('div');
    line.className = 'num';
    line.textContent = `${t(l, 'unallocated')} (${t(l, 'income').toLowerCase()}): ${formatMoney(s.unallocatedIncome)}`;
    banner.appendChild(line);
  }

  // Category pills filtered by operation type (expense vs income)
  const pills = $('categoryPills');
  pills.innerHTML = '';
  const visibleCategories = getCategoriesForType(itemType);
  if (!visibleCategories.includes(itemCategory)) {
    itemCategory = visibleCategories[0];
  }
  for (const cat of visibleCategories) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'cat-pill' + (itemCategory === cat ? ' active' : '');
    pill.textContent = t(l, `categories.${cat}`);
    pill.addEventListener('click', () => {
      itemCategory = cat;
      if (itemType === 'expense') lastExpenseCategory = cat;
      renderDayModal();
    });
    pills.appendChild(pill);
  }

  // Items list (uniform soft red / green)
  const list = $('itemsList');
  list.innerHTML = '';
  const items = record?.items || [];
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-items';
    empty.textContent = t(l, 'noItems');
    list.appendChild(empty);
  } else {
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'item-row';
      row.dataset.itemId = item.id;
      if (item.id === lastAddedItemId) {
        row.classList.add('item-enter');
      }

      const meta = document.createElement('div');
      meta.className = 'item-meta';
      const catLabel = getCategoryLabel(l, item.category);
      const title = document.createElement('div');
      title.className = 'item-title';
      title.textContent = item.title || catLabel;
      const cat = document.createElement('div');
      cat.className = 'item-cat';
      cat.textContent = catLabel;
      meta.appendChild(title);
      meta.appendChild(cat);

      const right = document.createElement('div');
      right.className = 'item-right';

      const amt = document.createElement('span');
      amt.className = `item-amount num ${item.type === 'income' ? 'is-income' : 'is-expense'}`;
      amt.textContent = item.type === 'income'
        ? formatMoney(item.amount, { signed: true })
        : formatMoney(-item.amount, { signed: true });
      right.appendChild(amt);

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'row-icon-btn';
      editBtn.title = t(l, 'edit');
      editBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
      editBtn.addEventListener('click', () => startEditItem(item));
      right.appendChild(editBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'row-icon-btn danger';
      delBtn.title = t(l, 'delete');
      delBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
      delBtn.addEventListener('click', () => deleteItemWithAnimation(item.id, row));
      right.appendChild(delBtn);

      row.appendChild(meta);
      row.appendChild(right);
      list.appendChild(row);
    }
    lastAddedItemId = null;
  }
}

function getOrCreateDay(dateKey) {
  if (!state.days[dateKey]) {
    state.days[dateKey] = createEmptyDay(dateKey);
  }
  return state.days[dateKey];
}

function finalizeDayChange(dateKey, { incomeChanged = false } = {}) {
  if (!state.deletedDays || typeof state.deletedDays !== 'object') {
    state.deletedDays = {};
  }
  const rec = state.days[dateKey];
  if (rec) {
    if (isDayRecordEmpty(rec)) {
      delete state.days[dateKey];
      state.deletedDays[dateKey] = new Date().toISOString();
    } else {
      rec.updatedAt = new Date().toISOString();
      delete state.deletedDays[dateKey];
    }
  } else {
    state.deletedDays[dateKey] = new Date().toISOString();
  }

  // Recalculate today's daily limit on today's income/top-up or any past-day edit
  // (never shrinks from today's expenses because basis excludes todayExpense)
  if ((incomeChanged && dateKey === todayKey) || dateKey < todayKey) {
    state.dailyLimit = computeDailyLimit(state, todayKey, { force: true });
  }

  persist();
  renderCalendar();
  renderSummaryBar();
  if (activeDayKey === dateKey) renderDayModal();
}

function resolveExpressionInInput(inputEl) {
  const raw = inputEl.value.trim();
  if (!raw || !isSimpleExpression(raw)) return;
  const val = evaluateExpression(raw);
  if (val !== null) {
    inputEl.value = String(val);
  }
}

function saveQuickEntry(e) {
  e.preventDefault();
  if (!activeDayKey) return;

  const inputEl = $('quickAmountInput');
  const raw = inputEl.value.trim();
  if (raw === '') {
    clearQuickEntry();
    return;
  }

  const parsed = parseAmount(raw, { allowZero: false, allowNegative: true });
  if (parsed === null || parsed === 0) {
    showToast(t(lang(), 'toastInvalidAmount'));
    return;
  }

  let targetType = quickType;
  if (!isSimpleExpression(raw)) {
    if (raw.startsWith('-')) targetType = 'expense';
    else if (raw.startsWith('+')) targetType = 'income';
  } else if (parsed < 0) {
    targetType = 'expense';
  }
  const amount = round2(Math.abs(parsed));
  inputEl.value = String(amount);

  const rec = getOrCreateDay(activeDayKey);
  const incomeChanged = targetType === 'income';
  if (targetType === 'expense') rec.quickExpense = amount;
  else rec.quickIncome = amount;
  quickType = targetType;

  finalizeDayChange(activeDayKey, { incomeChanged });
  showToast(t(lang(), 'quickSaved'));
}

function clearQuickEntry() {
  if (!activeDayKey || !state.days[activeDayKey]) return;
  const dateKey = activeDayKey;
  const snapshot = cloneDay(dateKey);
  const targetType = quickType;
  const incomeChanged = targetType === 'income';

  if (targetType === 'expense') state.days[dateKey].quickExpense = null;
  else state.days[dateKey].quickIncome = null;

  finalizeDayChange(dateKey, { incomeChanged });
  syncQuickInputFromState();

  showToast(t(lang(), 'toastDeleted'), {
    undoAction: () => {
      if (snapshot) state.days[dateKey] = snapshot;
      else delete state.days[dateKey];
      finalizeDayChange(dateKey, { incomeChanged });
      if (activeDayKey === dateKey) syncQuickInputFromState();
      showToast(t(lang(), 'toastRestored'));
    },
  });
}

function startEditItem(item) {
  editingItemId = item.id;
  itemType = item.type === 'income' ? 'income' : 'expense';
  const normalized = normalizeCategory(item.category);
  const allowed = getCategoriesForType(itemType);
  itemCategory = allowed.includes(normalized) ? normalized : allowed[0];
  if (itemType === 'expense') lastExpenseCategory = itemCategory;
  $('itemTitleInput').value = item.title || '';
  $('itemAmountInput').value = String(item.amount);
  renderDayModal();
  $('itemTitleInput').focus();
}

function cancelEditItem() {
  editingItemId = null;
  $('itemTitleInput').value = '';
  $('itemAmountInput').value = '';
  renderDayModal();
}

function submitItemForm(e) {
  e.preventDefault();
  if (!activeDayKey) return;

  const amountEl = $('itemAmountInput');
  resolveExpressionInInput(amountEl);
  const amount = parseAmount(amountEl.value);
  if (amount === null || amount <= 0) {
    showToast(t(lang(), 'toastInvalidAmount'));
    return;
  }

  const title = $('itemTitleInput').value.trim();
  const rec = getOrCreateDay(activeDayKey);
  if (!Array.isArray(rec.items)) rec.items = [];

  let incomeChanged = itemType === 'income';
  if (editingItemId) {
    const idx = rec.items.findIndex((x) => x.id === editingItemId);
    if (idx >= 0) {
      if (rec.items[idx].type === 'income') incomeChanged = true;
      rec.items[idx] = {
        ...rec.items[idx],
        type: itemType,
        title,
        amount,
        category: normalizeCategory(itemCategory),
      };
    }
    editingItemId = null;
  } else {
    const id = generateId();
    lastAddedItemId = id;
    rec.items.push({
      id,
      type: itemType,
      title,
      amount,
      category: normalizeCategory(itemCategory),
    });
  }

  $('itemTitleInput').value = '';
  amountEl.value = '';
  finalizeDayChange(activeDayKey, { incomeChanged });
}

function deleteItemWithAnimation(itemId, rowEl) {
  if (!activeDayKey || !state.days[activeDayKey]) return;
  const dateKey = activeDayKey;
  const snapshot = cloneDay(dateKey);
  const rec = state.days[dateKey];
  const target = rec.items.find((x) => x.id === itemId);
  if (!target) return;

  const performDelete = () => {
    if (!state.days[dateKey]) return;
    const incomeChanged = target.type === 'income';
    state.days[dateKey].items = state.days[dateKey].items.filter((x) => x.id !== itemId);
    if (editingItemId === itemId) cancelEditItem();

    finalizeDayChange(dateKey, { incomeChanged });

    showToast(t(lang(), 'toastDeleted'), {
      undoAction: () => {
        if (snapshot) state.days[dateKey] = snapshot;
        else delete state.days[dateKey];
        finalizeDayChange(dateKey, { incomeChanged });
        showToast(t(lang(), 'toastRestored'));
      },
    });
  };

  if (rowEl && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    rowEl.style.maxHeight = `${rowEl.offsetHeight}px`;
    void rowEl.offsetWidth;
    rowEl.classList.add('item-removing');
    setTimeout(performDelete, 210);
  } else {
    performDelete();
  }
}

// Calculator Modal logic
function formatCalcNumber(num) {
  if (!Number.isFinite(num)) return t(lang(), 'calcError');
  const rounded = round2(num);
  return String(rounded);
}

function formatCalcExprPretty(expr) {
  return expr
    .replace(/\*/g, ' × ')
    .replace(/\//g, ' ÷ ')
    .replace(/\+/g, ' + ')
    .replace(/−/g, ' − ')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderCalculatorDisplay() {
  const exprEl = $('calcExpression');
  const resEl = $('calcResult');
  exprEl.textContent = calcExpr ? formatCalcExprPretty(calcExpr) : '\u00a0';
  resEl.textContent = calcHasError ? t(lang(), 'calcError') : calcResultText;
  resEl.classList.toggle('is-error', calcHasError);
}

function calcInput(val) {
  if (calcHasError) {
    calcExpr = '';
    calcHasError = false;
  }

  const isOp = ['+', '−', '×', '÷'].includes(val);
  if (calcEvaluated && !isOp && val !== '%') {
    calcExpr = '';
  }
  calcEvaluated = false;

  if (isOp) {
    if (!calcExpr && val !== '−') {
      calcExpr = `${calcResultText}${val}`;
    } else if (['+', '−', '×', '÷'].includes(calcExpr.slice(-1))) {
      calcExpr = calcExpr.slice(0, -1) + val;
    } else {
      calcExpr += val;
    }
  } else if (val === '.') {
    // Prevent multiple dots in current number segment
    const parts = calcExpr.split(/[+−×÷]/);
    const currentSeg = parts[parts.length - 1] || '';
    if (currentSeg.includes('.')) return;
    calcExpr += currentSeg ? '.' : '0.';
  } else if (val === '%') {
    if (!calcExpr || ['+', '−', '×', '÷', '%'].includes(calcExpr.slice(-1))) return;
    calcExpr += '%';
  } else {
    calcExpr += val;
  }

  const live = evaluateExpression(calcExpr);
  if (live !== null) {
    calcResultText = formatCalcNumber(live);
  }
  renderCalculatorDisplay();
}

function calcClear() {
  calcExpr = '';
  calcResultText = '0';
  calcHasError = false;
  calcEvaluated = false;
  renderCalculatorDisplay();
}

function calcBackspace() {
  if (calcHasError) {
    calcClear();
    return;
  }
  calcExpr = calcExpr.slice(0, -1);
  if (!calcExpr) {
    calcResultText = '0';
  } else {
    const live = evaluateExpression(calcExpr);
    if (live !== null) {
      calcResultText = formatCalcNumber(live);
    }
  }
  renderCalculatorDisplay();
}

function calcEquals() {
  if (!calcExpr) return;
  const val = evaluateExpression(calcExpr);
  if (val === null) {
    calcHasError = true;
    calcResultText = t(lang(), 'calcError');
  } else {
    calcHasError = false;
    calcResultText = formatCalcNumber(val);
    calcExpr = calcResultText;
    calcEvaluated = true;
  }
  renderCalculatorDisplay();
}

function openCalcModal() {
  renderCalculatorDisplay();
  animateOpenModal($('calcModalBackdrop'));
}

function closeCalcModal() {
  animateCloseModal($('calcModalBackdrop'));
}

async function copyCalcResult() {
  if (calcHasError) return;
  const text = calcResultText;
  try {
    await navigator.clipboard.writeText(text);
    showToast(t(lang(), 'toastCopied'));
  } catch {
    // Silent fallback when clipboard API is blocked
    showToast(t(lang(), 'toastCopied'));
  }
}

// Settings modal
function renderQuickTemplatesBar() {
  const bar = $('quickTemplatesBar');
  const templates = Array.isArray(state.quickTemplates) ? state.quickTemplates : [];
  if (templates.length === 0) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }

  const l = lang();
  bar.hidden = false;
  bar.innerHTML = '';

  for (const tpl of templates) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tpl-chip';

    const label = getTemplateDisplayTitle(l, tpl);
    const titleSpan = document.createElement('span');
    titleSpan.textContent = label;
    chip.appendChild(titleSpan);

    const amtSpan = document.createElement('span');
    const isIncome = tpl.type === 'income';
    amtSpan.className = `tpl-chip-amt num ${isIncome ? 'is-income' : 'is-expense'}`;
    amtSpan.textContent = isIncome
      ? `+${tpl.amount.toFixed(2)} ₼`
      : `−${tpl.amount.toFixed(2)} ₼`;
    chip.appendChild(amtSpan);

    chip.addEventListener('click', () => applyQuickTemplate(tpl));
    bar.appendChild(chip);
  }
}

function applyQuickTemplate(tpl) {
  const dateKey = todayKey;
  const snapshot = cloneDay(dateKey);
  const rec = getOrCreateDay(dateKey);
  if (!Array.isArray(rec.items)) rec.items = [];

  const l = lang();
  const title = getTemplateDisplayTitle(l, tpl);
  const isIncome = tpl.type === 'income';
  const id = generateId();
  lastAddedItemId = id;
  rec.items.push({
    id,
    type: isIncome ? 'income' : 'expense',
    title,
    amount: round2(tpl.amount),
    category: normalizeCategory(tpl.category),
  });

  finalizeDayChange(dateKey, { incomeChanged: isIncome });

  const formattedAmt = isIncome
    ? `+${tpl.amount.toFixed(2)} ₼`
    : `−${tpl.amount.toFixed(2)} ₼`;
  showToast(t(l, 'toastTemplateAdded', { title, amount: formattedAmt }), {
    undoAction: () => {
      if (snapshot) state.days[dateKey] = snapshot;
      else delete state.days[dateKey];
      finalizeDayChange(dateKey, { incomeChanged: isIncome });
      showToast(t(lang(), 'toastRestored'));
    },
  });
}

// Analytics / Statistics Modal
function openStatsModal() {
  renderStatsModal();
  animateOpenModal($('statsModalBackdrop'));
}

function closeStatsModal() {
  animateCloseModal($('statsModalBackdrop'));
}

function renderStatsModal() {
  const l = lang();
  const analytics = getMonthAnalytics(state.days, viewYear, viewMonth, todayKey);
  $('statsModalTitle').textContent = `${DICT[l].months[viewMonth]} ${viewYear}`;
  $('statsSubtitle').textContent = `${t(l, 'statsTotalExpenses')}: ${formatMoney(analytics.totalExpense)}`;

  const container = $('statsContent');
  container.innerHTML = '';

  if (analytics.totalExpense <= 0) {
    const empty = document.createElement('div');
    empty.className = 'stats-empty';
    empty.textContent = t(l, 'statsEmpty');
    container.appendChild(empty);
    return;
  }

  const bars = document.createElement('div');
  bars.className = 'stats-bars';
  for (const row of analytics.categories) {
    const wrap = document.createElement('div');
    wrap.className = 'stat-bar-row';

    const head = document.createElement('div');
    head.className = 'stat-bar-head';
    const name = document.createElement('span');
    name.className = 'stat-bar-name';
    name.textContent = getCategoryLabel(l, row.key);
    const meta = document.createElement('span');
    meta.className = 'stat-bar-meta num';
    const amt = document.createElement('span');
    amt.className = 'stat-bar-amt';
    amt.textContent = formatMoney(row.amount);
    const pct = document.createElement('span');
    pct.className = 'stat-bar-pct';
    pct.textContent = `${row.percent}%`;
    meta.appendChild(amt);
    meta.appendChild(pct);
    head.appendChild(name);
    head.appendChild(meta);

    const track = document.createElement('div');
    track.className = 'stat-bar-track';
    const fill = document.createElement('div');
    fill.className = `stat-bar-fill cat-${row.key}`;
    fill.style.width = `${row.percent}%`;
    track.appendChild(fill);

    wrap.appendChild(head);
    wrap.appendChild(track);
    bars.appendChild(wrap);
  }
  container.appendChild(bars);

  const cards = document.createElement('div');
  cards.className = 'stats-cards';

  const maxCard = document.createElement('div');
  maxCard.className = 'stat-card';
  const maxLabel = document.createElement('div');
  maxLabel.className = 'stat-card-label';
  maxLabel.textContent = t(l, 'statsMaxDay');
  const maxVal = document.createElement('div');
  maxVal.className = 'stat-card-value num';
  maxVal.textContent = analytics.maxExpenseDay ? formatMoney(analytics.maxExpenseDay.amount) : '—';
  const maxSub = document.createElement('div');
  maxSub.className = 'stat-card-sub';
  maxSub.textContent = analytics.maxExpenseDay ? formatShortDate(analytics.maxExpenseDay.dateKey, l) : '';
  maxCard.appendChild(maxLabel);
  maxCard.appendChild(maxVal);
  maxCard.appendChild(maxSub);

  const avgCard = document.createElement('div');
  avgCard.className = 'stat-card';
  const avgLabel = document.createElement('div');
  avgLabel.className = 'stat-card-label';
  avgLabel.textContent = t(l, 'statsAvgDay');
  const avgVal = document.createElement('div');
  avgVal.className = 'stat-card-value num';
  avgVal.textContent = formatMoney(analytics.avgPerDay);
  const avgSub = document.createElement('div');
  avgSub.className = 'stat-card-sub num';
  avgSub.textContent = t(l, 'statsAvgBasis', {
    total: formatMoney(analytics.totalExpense),
    days: analytics.avgDays,
  });
  avgCard.appendChild(avgLabel);
  avgCard.appendChild(avgVal);
  avgCard.appendChild(avgSub);

  cards.appendChild(maxCard);
  cards.appendChild(avgCard);
  container.appendChild(cards);
}

function renderTemplateCategoryOptions() {
  const select = $('templateCategorySelect');
  if (!select) return;
  const prev = select.value || 'transport';
  select.innerHTML = '';
  const l = lang();
  for (const cat of CATEGORIES) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = t(l, `categories.${cat}`);
    select.appendChild(opt);
  }
  select.value = CATEGORIES.includes(prev) ? prev : 'transport';
}

function renderSettingsTemplatesList() {
  const list = $('templatesList');
  if (!list) return;
  const l = lang();
  const templates = Array.isArray(state.quickTemplates) ? state.quickTemplates : [];
  list.innerHTML = '';

  if (templates.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-items';
    empty.textContent = t(l, 'noTemplates');
    list.appendChild(empty);
    return;
  }

  for (const tpl of templates) {
    const row = document.createElement('div');
    row.className = 'tpl-row';

    const meta = document.createElement('div');
    meta.className = 'tpl-row-meta';
    const title = document.createElement('span');
    title.className = 'tpl-row-title';
    title.textContent = getTemplateDisplayTitle(l, tpl);
    const cat = document.createElement('span');
    cat.className = 'tpl-row-cat';
    cat.textContent = getCategoryLabel(l, tpl.category);
    meta.appendChild(title);
    meta.appendChild(cat);

    const right = document.createElement('div');
    right.className = 'tpl-row-right';
    const amt = document.createElement('span');
    const isIncome = tpl.type === 'income';
    amt.className = `item-amount num ${isIncome ? 'is-income' : 'is-expense'}`;
    amt.textContent = isIncome
      ? `+${tpl.amount.toFixed(2)} ₼`
      : `−${tpl.amount.toFixed(2)} ₼`;
    right.appendChild(amt);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'row-icon-btn danger';
    delBtn.title = t(l, 'delete');
    delBtn.textContent = '×';
    delBtn.style.fontSize = '18px';
    delBtn.addEventListener('click', () => deleteQuickTemplate(tpl.id));
    right.appendChild(delBtn);

    row.appendChild(meta);
    row.appendChild(right);
    list.appendChild(row);
  }
}

function addQuickTemplate(e) {
  e.preventDefault();
  const titleInput = $('templateTitleInput');
  const amountInput = $('templateAmountInput');
  const categorySelect = $('templateCategorySelect');

  const amount = parseAmount(amountInput.value);
  if (amount === null || amount <= 0) {
    showToast(t(lang(), 'toastInvalidAmount'));
    return;
  }

  const category = normalizeCategory(categorySelect.value);
  const type = category === 'income' ? 'income' : 'expense';
  const title = titleInput.value.trim() || getCategoryLabel(lang(), category);

  if (!Array.isArray(state.quickTemplates)) {
    state.quickTemplates = [];
  }
  state.quickTemplates.push({
    id: generateId(),
    title,
    amount: round2(amount),
    category,
    type,
  });
  state.quickTemplatesUpdatedAt = new Date().toISOString();

  titleInput.value = '';
  amountInput.value = '';
  persist();
  renderSettingsTemplatesList();
  renderQuickTemplatesBar();
  showToast(t(lang(), 'toastTemplateSaved'));
}

function deleteQuickTemplate(id) {
  if (!Array.isArray(state.quickTemplates)) return;
  state.quickTemplates = state.quickTemplates.filter((tpl) => tpl.id !== id);
  state.quickTemplatesUpdatedAt = new Date().toISOString();
  persist();
  renderSettingsTemplatesList();
  renderQuickTemplatesBar();
  showToast(t(lang(), 'toastTemplateDeleted'));
}

function renderReserveHistoryList() {
  const list = $('reserveHistoryList');
  if (!list) return;
  const history = Array.isArray(state.reservedHistory) ? state.reservedHistory : [];
  list.innerHTML = '';

  if (history.length === 0) {
    list.hidden = true;
    return;
  }

  const l = lang();
  list.hidden = false;
  for (const entry of history) {
    const row = document.createElement('div');
    row.className = 'reserve-history-row';

    const dateEl = document.createElement('span');
    dateEl.className = 'reserve-history-date num';
    dateEl.textContent = t(l, 'reserveHistoryFrom', { date: formatFullDate(entry.date, l) });

    const right = document.createElement('div');
    right.className = 'reserve-history-right';

    const amtEl = document.createElement('span');
    amtEl.className = 'reserve-history-amt num';
    amtEl.textContent = `${entry.amount.toFixed(2)} ₼`;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'row-icon-btn danger';
    delBtn.title = t(l, 'delete');
    delBtn.setAttribute('aria-label', t(l, 'delete'));
    delBtn.textContent = '×';
    delBtn.style.fontSize = '16px';
    delBtn.addEventListener('click', () => deleteReserveHistoryEntry(entry.date));

    right.appendChild(amtEl);
    right.appendChild(delBtn);
    row.appendChild(dateEl);
    row.appendChild(right);
    list.appendChild(row);
  }
}

function deleteReserveHistoryEntry(dateStr) {
  state.reservedHistory = removeReservedHistoryEntry(state.reservedHistory, dateStr);
  state.reservedAmount = getReservedAmountForDate(state.reservedHistory, todayKey);
  state.reservedAmountUpdatedAt = new Date().toISOString();
  state.dailyLimit = computeDailyLimit(state, todayKey, { force: true });

  $('reserveAmountInput').value = String(getReservedAmountForDate(state, todayKey));
  persist();
  renderReserveHistoryList();
  renderSummaryBar();
  showToast(t(lang(), 'toastReserveDeleted'));
}

function openSettingsModal({ focusReserve = false } = {}) {
  syncConfig = loadSyncConfig();
  const { currentBalance } = getBalanceBreakdown(state, todayKey);
  $('manualBalanceInput').value = String(currentBalance);
  $('reserveAmountInput').value = String(getReservedAmountForDate(state, todayKey));
  $('reserveDateInput').value = todayKey;
  renderReserveHistoryList();
  renderTemplateCategoryOptions();
  renderSettingsTemplatesList();
  $('supabaseUrlInput').value = syncConfig.url || '';
  $('supabaseKeyInput').value = syncConfig.anonKey || '';
  $('syncKeyInput').value = syncConfig.syncKey || '';
  $('autoSyncCheckbox').checked = Boolean(syncConfig.autoSync);
  renderSyncStatus();
  animateOpenModal($('settingsModalBackdrop'));
  if (focusReserve) {
    setTimeout(() => {
      const el = $('reserveAmountInput');
      el.focus();
      el.select();
    }, 140);
  }
}

function closeSettingsModal() {
  animateCloseModal($('settingsModalBackdrop'));
}

function renderSyncStatus() {
  const el = $('syncStatusText');
  if (!syncConfig.lastSyncAt) {
    el.textContent = t(lang(), 'syncNever');
  } else {
    const dt = new Date(syncConfig.lastSyncAt);
    const formatted = dt.toLocaleString(lang() === 'en' ? 'en-GB' : 'ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    el.textContent = t(lang(), 'syncLast', { time: formatted });
  }
}

function applyManualBalance() {
  const target = parseAmount($('manualBalanceInput').value, { allowZero: true, allowNegative: true });
  if (target === null) {
    showToast(t(lang(), 'toastInvalidAmount'));
    return;
  }

  const { currentBalance } = getBalanceBreakdown(state, todayKey);
  const delta = round2(target - currentBalance);
  state.baseBalance = round2((Number(state.baseBalance) || 0) + delta);
  state.baseBalanceUpdatedAt = new Date().toISOString();
  state.dailyLimit = computeDailyLimit(state, todayKey, { force: true });

  persist();
  renderSummaryBar();
  showToast(t(lang(), 'toastBalanceUpdated'));
}

function applyReservedAmount() {
  const raw = $('reserveAmountInput').value.trim();
  const parsed = raw === '' ? 0 : parseAmount(raw, { allowZero: true, allowNegative: false });
  if (parsed === null || parsed < 0) {
    showToast(t(lang(), 'toastInvalidReserve'));
    return;
  }

  const dateStr = $('reserveDateInput').value || todayKey;
  state.reservedHistory = upsertReservedHistory(state.reservedHistory, dateStr, parsed);
  state.reservedAmount = getReservedAmountForDate(state.reservedHistory, todayKey);
  state.reservedAmountUpdatedAt = new Date().toISOString();
  state.dailyLimit = computeDailyLimit(state, todayKey, { force: true });

  persist();
  renderReserveHistoryList();
  renderSummaryBar();
  showToast(t(lang(), 'toastReserveUpdated'));
}

function saveSyncFields() {
  // Never overwrite saved syncConfig from unpopulated inputs while Settings modal is closed
  if ($('settingsModalBackdrop').hidden) return;
  syncConfig = {
    ...loadSyncConfig(),
    url: $('supabaseUrlInput').value.trim(),
    anonKey: $('supabaseKeyInput').value.trim(),
    syncKey: $('syncKeyInput').value.trim(),
    autoSync: $('autoSyncCheckbox').checked,
  };
  saveSyncConfig(syncConfig);
}

async function runSync({ silent = false, keepalive = false } = {}) {
  if (!isSyncConfigured(syncConfig)) {
    if (!silent) showToast(t(lang(), 'toastSyncMissing'));
    return;
  }

  if (syncInFlight) {
    syncQueued = true;
    return;
  }

  clearTimeout(syncTimer);
  syncTimer = null;
  hasPendingSync = false;
  syncInFlight = true;
  try {
    const result = await syncWithSupabase(state, syncConfig, { keepalive });
    // Re-merge with current in-memory state so edits made while request was in flight are preserved
    state = mergeStates(state, result.state, todayKey);
    state.dailyLimit = computeDailyLimit(state, todayKey, { force: false });
    saveLocalState(state);
    syncConfig.lastSyncAt = result.syncedAt;
    saveSyncConfig(syncConfig);
    lastAutoPullAt = Date.now();
    renderAll();
    if (!silent) showToast(t(lang(), 'toastSyncOk'));
  } catch (err) {
    if (keepalive) hasPendingSync = true;
    if (!silent) showToast(t(lang(), 'toastSyncErr', { msg: err.message || 'error' }));
  } finally {
    syncInFlight = false;
    if (syncQueued) {
      syncQueued = false;
      runSync({ silent: true });
    }
  }
}

function triggerAutoSyncPull({ force = false } = {}) {
  if (!syncConfig.autoSync || !isSyncConfigured(syncConfig)) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const nowMs = Date.now();
  if (!force && !hasPendingSync && nowMs - lastAutoPullAt < 4000) return;
  lastAutoPullAt = nowMs;
  runSync({ silent: true });
}

function flushPendingSyncOnHide() {
  if (!syncConfig.autoSync || !isSyncConfigured(syncConfig)) return;
  if (!hasPendingSync && !syncTimer) return;
  clearTimeout(syncTimer);
  syncTimer = null;
  runSync({ silent: true, keepalive: true });
}

function navigateMonth(delta) {
  viewMonth += delta;
  if (viewMonth < 0) {
    viewMonth = 11;
    viewYear -= 1;
  } else if (viewMonth > 11) {
    viewMonth = 0;
    viewYear += 1;
  }
  renderCalendar(delta > 0 ? 'next' : 'prev');
  renderSummaryBar();
}

// Event listeners
function bindEvents() {
  $('prevMonthBtn').addEventListener('click', () => navigateMonth(-1));
  $('nextMonthBtn').addEventListener('click', () => navigateMonth(1));

  // Mobile horizontal swipe on calendar grid to switch months
  const calWrap = document.querySelector('.calendar-wrap');
  let touchStartX = 0;
  let touchStartY = 0;
  let touchTracking = false;
  calWrap.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    touchTracking = true;
  }, { passive: true });
  calWrap.addEventListener('touchend', (e) => {
    if (!touchTracking || e.changedTouches.length !== 1) return;
    touchTracking = false;
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      navigateMonth(dx < 0 ? 1 : -1);
    }
  }, { passive: true });

  $('langBtn').addEventListener('click', () => {
    state.lang = lang() === 'ru' ? 'en' : 'ru';
    persist({ triggerSync: false });
    renderAll();
  });

  // Stats modal events
  $('statsBtn').addEventListener('click', openStatsModal);
  $('closeStatsBtn').addEventListener('click', closeStatsModal);
  $('statsModalBackdrop').addEventListener('click', (e) => {
    if (e.target === $('statsModalBackdrop')) closeStatsModal();
  });
  $('statsPrevMonthBtn').addEventListener('click', () => {
    navigateMonth(-1);
    renderStatsModal();
  });
  $('statsNextMonthBtn').addEventListener('click', () => {
    navigateMonth(1);
    renderStatsModal();
  });

  // Calculator modal events
  $('calcBtn').addEventListener('click', openCalcModal);
  $('closeCalcBtn').addEventListener('click', closeCalcModal);
  $('calcModalBackdrop').addEventListener('click', (e) => {
    if (e.target === $('calcModalBackdrop')) closeCalcModal();
  });
  $('calcCopyBtn').addEventListener('click', copyCalcResult);
  $('calcGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.action === 'clear') calcClear();
    else if (btn.dataset.action === 'backspace') calcBackspace();
    else if (btn.dataset.action === 'equals') calcEquals();
    else if (btn.dataset.value) calcInput(btn.dataset.value);
  });

  // Settings modal events
  $('settingsBtn').addEventListener('click', () => openSettingsModal());
  $('resetTodayBtn').addEventListener('click', resetSelectedDateToToday);
  $('openSelectedDayBtn').addEventListener('click', () => openDayModal(selectedDateKey || todayKey));
  $('reserveQuickBtn').addEventListener('click', () => openSettingsModal({ focusReserve: true }));
  $('reservedSummaryBtn').addEventListener('click', () => openSettingsModal({ focusReserve: true }));
  $('closeSettingsBtn').addEventListener('click', closeSettingsModal);
  $('settingsModalBackdrop').addEventListener('click', (e) => {
    if (e.target === $('settingsModalBackdrop')) closeSettingsModal();
  });

  $('refreshLimitBtn').addEventListener('click', () => {
    todayKey = getTodayKey();
    state.dailyLimit = computeDailyLimit(state, todayKey, { force: true });
    persist();
    renderSummaryBar();
    showToast(t(lang(), 'toastLimitUpdated'));
  });

  // Day modal controls
  $('prevDayBtn').addEventListener('click', () => navigateDay(-1));
  $('nextDayBtn').addEventListener('click', () => navigateDay(1));
  $('closeDayModalBtn').addEventListener('click', closeDayModal);
  $('dayModalBackdrop').addEventListener('click', (e) => {
    if (e.target === $('dayModalBackdrop')) closeDayModal();
  });

  $('tabQuickBtn').addEventListener('click', () => {
    activeTab = 'quick';
    syncQuickInputFromState();
    renderDayModal();
    setTimeout(() => $('quickAmountInput').focus(), 40);
  });

  $('tabDetailBtn').addEventListener('click', () => {
    activeTab = 'detail';
    renderDayModal();
  });

  $('quickTypeExpense').addEventListener('click', () => {
    quickType = 'expense';
    syncQuickInputFromState();
    renderDayModal();
  });

  $('quickTypeIncome').addEventListener('click', () => {
    quickType = 'income';
    syncQuickInputFromState();
    renderDayModal();
  });

  $('quickAmountInput').addEventListener('blur', () => resolveExpressionInInput($('quickAmountInput')));
  $('itemAmountInput').addEventListener('blur', () => resolveExpressionInInput($('itemAmountInput')));

  $('quickForm').addEventListener('submit', saveQuickEntry);
  $('quickClearBtn').addEventListener('click', clearQuickEntry);

  $('itemTypeExpense').addEventListener('click', () => {
    setItemType('expense');
    renderDayModal();
  });

  $('itemTypeIncome').addEventListener('click', () => {
    setItemType('income');
    renderDayModal();
  });

  $('itemTitleInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('itemAmountInput').focus();
    }
  });

  $('itemForm').addEventListener('submit', submitItemForm);
  $('itemCancelEditBtn').addEventListener('click', cancelEditItem);

  // Settings actions
  $('applyBalanceBtn').addEventListener('click', applyManualBalance);
  $('manualBalanceInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyManualBalance();
    }
  });
  $('applyReserveBtn').addEventListener('click', applyReservedAmount);
  $('reserveAmountInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyReservedAmount();
    }
  });
  $('templateAmountInput').addEventListener('blur', () => resolveExpressionInInput($('templateAmountInput')));
  $('templateForm').addEventListener('submit', addQuickTemplate);
  $('exportJsonBtn').addEventListener('click', () => {
    exportStateAsJson(state);
    showToast(t(lang(), 'toastExported'));
  });

  $('importJsonBtn').addEventListener('click', () => $('importFileInput').click());
  $('importFileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const imported = await importStateFromFile(file);
      const importedHistory = normalizeReservedHistory(
        imported.reservedHistory,
        imported.reservedAmount,
        todayKey
      );
      state = {
        ...state,
        ...imported,
        reservedHistory: importedHistory,
        reservedAmount: getReservedAmountForDate(importedHistory, todayKey),
        quickTemplates: normalizeQuickTemplates(imported.quickTemplates),
        days: imported.days || {},
        deletedDays: normalizeDeletedDays(imported.deletedDays),
      };
      state.dailyLimit = computeDailyLimit(state, todayKey, { force: true });
      persist();
      renderAll();
      showToast(t(lang(), 'toastImported'));
    } catch {
      showToast(t(lang(), 'toastImportError'));
    }
  });

  $('generateKeyBtn').addEventListener('click', () => {
    $('syncKeyInput').value = generateSyncKey();
  });

  $('copyKeyBtn').addEventListener('click', async () => {
    const val = $('syncKeyInput').value.trim();
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      showToast(t(lang(), 'toastKeyCopied'));
    } catch {
      // Fallback no-op if clipboard blocked
    }
  });

  $('saveSyncBtn').addEventListener('click', () => {
    saveSyncFields();
    showToast(t(lang(), 'save'));
    if (syncConfig.autoSync && isSyncConfigured(syncConfig)) {
      triggerAutoSyncPull({ force: true });
    }
  });

  $('syncNowBtn').addEventListener('click', () => {
    saveSyncFields();
    runSync({ silent: false });
  });

  // Mobile swipe-down-to-close for all bottom sheets
  attachSheetSwipeToClose($('dayModalBackdrop'), closeDayModal);
  attachSheetSwipeToClose($('statsModalBackdrop'), closeStatsModal);
  attachSheetSwipeToClose($('calcModalBackdrop'), closeCalcModal);
  attachSheetSwipeToClose($('settingsModalBackdrop'), closeSettingsModal);

  // Keyboard shortcuts: Escape, Left/Right, plus Calculator keys
  document.addEventListener('keydown', (e) => {
    const calcOpen = !$('calcModalBackdrop').hidden;
    const statsOpen = !$('statsModalBackdrop').hidden;
    const dayOpen = !$('dayModalBackdrop').hidden;
    const settingsOpen = !$('settingsModalBackdrop').hidden;

    if (e.key === 'Escape') {
      if (calcOpen) closeCalcModal();
      if (statsOpen) closeStatsModal();
      if (dayOpen) closeDayModal();
      if (settingsOpen) closeSettingsModal();
      if (!calcOpen && !statsOpen && !dayOpen && !settingsOpen && selectedDateKey !== todayKey) {
        resetSelectedDateToToday();
      }
      return;
    }

    if (calcOpen) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        calcInput(e.key);
      } else if (e.key === '.' || e.key === ',') {
        e.preventDefault();
        calcInput('.');
      } else if (e.key === '+') {
        e.preventDefault();
        calcInput('+');
      } else if (e.key === '-') {
        e.preventDefault();
        calcInput('−');
      } else if (e.key === '*') {
        e.preventDefault();
        calcInput('×');
      } else if (e.key === '/') {
        e.preventDefault();
        calcInput('÷');
      } else if (e.key === '%') {
        e.preventDefault();
        calcInput('%');
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        calcEquals();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        calcBackspace();
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        calcClear();
      }
      return;
    }

    // Ignore navigation hotkeys when typing in an input/textarea or using modifiers
    const target = e.target;
    const isEditingField = target && (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable
    );
    if (isEditingField || e.ctrlKey || e.metaKey || e.altKey || settingsOpen) return;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (dayOpen) navigateDay(-1);
      else {
        navigateMonth(-1);
        if (statsOpen) renderStatsModal();
      }
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (dayOpen) navigateDay(1);
      else {
        navigateMonth(1);
        if (statsOpen) renderStatsModal();
      }
    }
  });

  // Detect midnight / date rollover when returning to tab
  const checkRollover = () => {
    const current = getTodayKey();
    if (current !== todayKey) {
      const wasOnToday = selectedDateKey === todayKey;
      todayKey = current;
      if (wasOnToday) selectedDateKey = current;
      state.dailyLimit = computeDailyLimit(state, todayKey, { force: false });
      saveLocalState(state);
      renderCalendar();
      renderSummaryBar();
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkRollover();
      triggerAutoSyncPull();
    } else if (document.visibilityState === 'hidden') {
      flushPendingSyncOnHide();
    }
  });
  window.addEventListener('focus', () => {
    checkRollover();
    triggerAutoSyncPull();
  });
  window.addEventListener('online', () => triggerAutoSyncPull({ force: true }));
  window.addEventListener('pagehide', flushPendingSyncOnHide);
}

// Service Worker registration
function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./service-worker.js').catch((err) => {
      console.warn('SW registration failed:', err);
    });
  }
}

bindEvents();
renderAll();
registerServiceWorker();
triggerAutoSyncPull({ force: true });
