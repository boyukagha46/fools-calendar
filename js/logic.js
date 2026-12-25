export const CATEGORIES = ['transport', 'food', 'fun', 'income', 'other'];
export const EXPENSE_CATEGORIES = ['transport', 'food', 'fun', 'other'];
export const INCOME_CATEGORIES = ['income', 'other'];

export const DEFAULT_QUICK_TEMPLATES = [
  { id: 'tpl-bus', title: 'Автобус', amount: 0.6, category: 'transport', type: 'expense' },
  { id: 'tpl-metro', title: 'Метро', amount: 0.6, category: 'transport', type: 'expense' },
];

export function cloneDefaultTemplates() {
  return DEFAULT_QUICK_TEMPLATES.map((tpl) => ({ ...tpl }));
}

export function normalizeQuickTemplates(raw) {
  if (!Array.isArray(raw)) return cloneDefaultTemplates();
  return raw
    .filter((t) => t && typeof t === 'object' && Number(t.amount) > 0)
    .map((t) => {
      const cat = normalizeCategory(t.category);
      const type = t.type === 'income' || cat === 'income' ? 'income' : 'expense';
      return {
        id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : generateId(),
        title: typeof t.title === 'string' ? t.title.trim() : '',
        amount: round2(Math.abs(Number(t.amount))),
        category: cat,
        type,
      };
    });
}

export function getCategoriesForType(type) {
  return type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

const LEGACY_CATEGORY_MAP = {
  bus: 'transport',
  transport: 'transport',
  food: 'food',
  fun: 'fun',
  income: 'income',
  stipend: 'income',
  scholarship: 'income',
  other: 'other',
};

export function normalizeCategory(raw) {
  if (typeof raw !== 'string') return 'other';
  const key = raw.trim().toLowerCase();
  return LEGACY_CATEGORY_MAP[key] || 'other';
}

export function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalize historical reserve entries into a date-sorted array of unique { date, amount }.
 * Migrates legacy single reservedAmount (> 0) into a single entry dated fallbackDate.
 */
export function normalizeReservedHistory(rawHistory, legacyAmount = 0, fallbackDate = getTodayKey()) {
  if (Array.isArray(rawHistory)) {
    const byDate = new Map();
    for (const entry of rawHistory) {
      if (!entry || typeof entry !== 'object') continue;
      const date = typeof entry.date === 'string' ? entry.date.trim() : '';
      const num = Number(entry.amount);
      if (!DATE_KEY_RE.test(date) || !Number.isFinite(num) || num < 0) continue;
      byDate.set(date, round2(num));
    }
    return Array.from(byDate.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, amount]) => ({ date, amount }));
  }

  const legacy = Math.max(0, round2(Number(legacyAmount) || 0));
  if (legacy > 0 && DATE_KEY_RE.test(fallbackDate)) {
    return [{ date: fallbackDate, amount: legacy }];
  }
  return [];
}

/**
 * Returns the reserve amount effective on dateStr (latest entry with date <= dateStr).
 * Accepts either a state object or a reservedHistory array.
 * Falls back to legacy state.reservedAmount only when reservedHistory is absent/empty
 * and reservedAmount > 0 (for backward compatibility).
 */
export function getReservedAmountForDate(stateOrHistory, dateStr = getTodayKey()) {
  if (Array.isArray(stateOrHistory)) {
    let matched = null;
    for (const entry of stateOrHistory) {
      if (!entry || typeof entry.date !== 'string') continue;
      if (entry.date <= dateStr && (!matched || entry.date >= matched.date)) {
        matched = entry;
      }
    }
    return matched ? Math.max(0, round2(Number(matched.amount) || 0)) : 0;
  }

  const state = stateOrHistory || {};
  const history = Array.isArray(state.reservedHistory) ? state.reservedHistory : null;
  if (history && history.length > 0) {
    return getReservedAmountForDate(history, dateStr);
  }
  return Math.max(0, round2(Number(state.reservedAmount) || 0));
}

export function upsertReservedHistory(history, dateStr, amount) {
  const normalized = normalizeReservedHistory(Array.isArray(history) ? history : []);
  if (!DATE_KEY_RE.test(dateStr)) return normalized;
  const val = Math.max(0, round2(Number(amount) || 0));
  const filtered = normalized.filter((e) => e.date !== dateStr);
  filtered.push({ date: dateStr, amount: val });
  filtered.sort((a, b) => a.date.localeCompare(b.date));
  return filtered;
}

export function removeReservedHistoryEntry(history, dateStr) {
  const normalized = normalizeReservedHistory(Array.isArray(history) ? history : []);
  return normalized.filter((e) => e.date !== dateStr);
}

/**
 * Safe arithmetic expression evaluator (no eval/Function).
 * Supports +, -, *, /, unary +/-, %, parentheses, and comma decimals.
 * Returns null on invalid syntax or division by zero.
 */
export function evaluateExpression(raw) {
  if (typeof raw !== 'string') return null;
  let expr = raw
    .trim()
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–—]/g, '-');

  if (!expr) return null;
  if (!/^[0-9.+\-*/()%]+$/.test(expr)) return null;

  // Tokenizer
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let numStr = '';
      let dots = 0;
      while (i < expr.length && ((expr[i] >= '0' && expr[i] <= '9') || expr[i] === '.')) {
        if (expr[i] === '.') dots += 1;
        if (dots > 1) return null;
        numStr += expr[i++];
      }
      if (numStr === '.') return null;
      const val = Number(numStr);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if ('+-*/()%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    return null;
  }

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++] || null;

  function parsePrimary() {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === 'num') {
      consume();
      let val = tok.value;
      // Postfix percent: e.g. 50% -> 0.5
      while (peek()?.type === 'op' && peek().value === '%') {
        consume();
        val /= 100;
      }
      return val;
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const inner = parseAddSub();
      if (inner === null || peek()?.value !== ')') return null;
      consume();
      let val = inner;
      while (peek()?.type === 'op' && peek().value === '%') {
        consume();
        val /= 100;
      }
      return val;
    }
    return null;
  }

  function parseUnary() {
    const tok = peek();
    if (tok?.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      consume();
      const v = parseUnary();
      if (v === null) return null;
      return tok.value === '-' ? -v : v;
    }
    return parsePrimary();
  }

  function parseMulDiv() {
    let left = parseUnary();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parseUnary();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  function parseAddSub() {
    let left = parseMulDiv();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const rightTokStart = pos;
      // Support convenient calculator percentage like 100 + 10% -> 110
      const right = parseMulDiv();
      if (right === null) return null;
      const slice = tokens.slice(rightTokStart, pos);
      const isTrailingPercent = slice.length === 2 && slice[0].type === 'num' && slice[1].value === '%';
      const rhs = isTrailingPercent ? left * right : right;
      left = op === '+' ? left + rhs : left - rhs;
    }
    return left;
  }

  const result = parseAddSub();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) return null;
  return round2(result);
}

export function isSimpleExpression(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim().replace(/^[+-]/, '');
  return /[+\-*/×÷−%]/.test(trimmed);
}

export function parseAmount(raw, { allowZero = false, allowNegative = false } = {}) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    if (!allowNegative && raw < 0) return null;
    if (!allowZero && raw === 0) return null;
    return round2(raw);
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '+') return null;

  const n = isSimpleExpression(trimmed)
    ? evaluateExpression(trimmed)
    : Number(trimmed.replace(/\s+/g, '').replace(',', '.'));

  if (n === null || !Number.isFinite(n)) return null;
  if (!allowNegative && n < 0) return null;
  if (!allowZero && n === 0) return null;
  return round2(n);
}

export function formatDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return { year: y, monthIndex: m - 1, day: d };
}

export function shiftDateKey(key, deltaDays) {
  const { year, monthIndex, day } = parseDateKey(key);
  const dt = new Date(year, monthIndex, day + deltaDays);
  return formatDateKey(dt);
}

export function getTodayKey(now = new Date()) {
  return formatDateKey(now);
}

export function getDaysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function getMonthGrid(year, monthIndex, todayKey = getTodayKey()) {
  const firstDay = new Date(year, monthIndex, 1);
  // JS: 0=Sun..6=Sat -> Mon=0..Sun=6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = getDaysInMonth(year, monthIndex);
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells = [];
  for (let i = 0; i < totalCells; i++) {
    const cellDate = new Date(year, monthIndex, 1 - startOffset + i);
    const key = formatDateKey(cellDate);
    cells.push({
      key,
      day: cellDate.getDate(),
      inCurrentMonth: cellDate.getMonth() === monthIndex && cellDate.getFullYear() === year,
      isToday: key === todayKey,
    });
  }
  return cells;
}

export function getExpenseColor(amount) {
  const a = Math.abs(amount);
  if (a <= 3) return '#d4d4d8';
  if (a <= 5) return '#fca5a5';
  if (a <= 10) return '#f87171';
  if (a <= 20) return '#ef4444';
  return '#e11d48';
}

export function getIncomeColor(amount) {
  const a = Math.abs(amount);
  return a <= 50 ? '#86efac' : '#22c55e';
}

export function getExpenseBadgeStyle(amount) {
  const a = Math.abs(amount);
  if (a <= 3) return { bg: '#3f3f46', text: '#f4f4f5' };
  if (a <= 5) return { bg: '#fca5a5', text: '#3b0808' };
  if (a <= 10) return { bg: '#f87171', text: '#2b0606' };
  if (a <= 20) return { bg: '#ef4444', text: '#ffffff' };
  return { bg: '#e11d48', text: '#ffffff' };
}

export function getIncomeBadgeStyle(amount) {
  const a = Math.abs(amount);
  if (a <= 50) return { bg: '#86efac', text: '#052e16' };
  return { bg: '#16a34a', text: '#ffffff' };
}

export function getDaySummary(dayRecord) {
  if (!dayRecord) {
    return {
      quickExpense: null,
      quickIncome: null,
      itemsExpense: 0,
      itemsIncome: 0,
      totalExpense: 0,
      totalIncome: 0,
      unallocatedExpense: 0,
      unallocatedIncome: 0,
      hasData: false,
    };
  }

  const items = Array.isArray(dayRecord.items) ? dayRecord.items : [];
  let itemsExpense = 0;
  let itemsIncome = 0;
  for (const item of items) {
    const val = Number(item.amount) || 0;
    if (item.type === 'income') itemsIncome += val;
    else itemsExpense += val;
  }
  itemsExpense = round2(itemsExpense);
  itemsIncome = round2(itemsIncome);

  const quickExpense = typeof dayRecord.quickExpense === 'number' && dayRecord.quickExpense > 0
    ? round2(dayRecord.quickExpense)
    : null;
  const quickIncome = typeof dayRecord.quickIncome === 'number' && dayRecord.quickIncome > 0
    ? round2(dayRecord.quickIncome)
    : null;

  const totalExpense = quickExpense !== null ? Math.max(quickExpense, itemsExpense) : itemsExpense;
  const totalIncome = quickIncome !== null ? Math.max(quickIncome, itemsIncome) : itemsIncome;

  const unallocatedExpense = quickExpense !== null ? Math.max(0, round2(quickExpense - itemsExpense)) : 0;
  const unallocatedIncome = quickIncome !== null ? Math.max(0, round2(quickIncome - itemsIncome)) : 0;

  return {
    quickExpense,
    quickIncome,
    itemsExpense,
    itemsIncome,
    totalExpense: round2(totalExpense),
    totalIncome: round2(totalIncome),
    unallocatedExpense,
    unallocatedIncome,
    hasData: totalExpense > 0 || totalIncome > 0 || items.length > 0,
  };
}

export function getMonthTotals(daysMap, year, monthIndex, upToKey = null) {
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;
  let income = 0;
  let expense = 0;
  for (const [key, record] of Object.entries(daysMap || {})) {
    if (!key.startsWith(prefix)) continue;
    if (upToKey && key > upToKey) continue;
    const s = getDaySummary(record);
    income += s.totalIncome;
    expense += s.totalExpense;
  }
  return {
    income: round2(income),
    expense: round2(expense),
    net: round2(income - expense),
  };
}

export function getMonthAnalytics(daysMap, year, monthIndex, todayKey = getTodayKey()) {
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;
  const catSums = { transport: 0, food: 0, fun: 0, other: 0 };
  let totalExpense = 0;
  let maxExpenseDay = null;

  for (const [key, record] of Object.entries(daysMap || {})) {
    if (!key.startsWith(prefix)) continue;
    const s = getDaySummary(record);
    if (s.totalExpense <= 0) continue;

    totalExpense += s.totalExpense;
    if (!maxExpenseDay || s.totalExpense > maxExpenseDay.amount) {
      maxExpenseDay = { dateKey: key, amount: s.totalExpense };
    }

    const items = Array.isArray(record.items) ? record.items : [];
    for (const item of items) {
      if (item.type === 'income') continue;
      const amt = Number(item.amount) || 0;
      if (amt <= 0) continue;
      const norm = normalizeCategory(item.category);
      const bucket = EXPENSE_CATEGORIES.includes(norm) ? norm : 'other';
      catSums[bucket] += amt;
    }

    // Any quick/unallocated expense goes into "other" so totals match the month summary
    if (s.unallocatedExpense > 0) {
      catSums.other += s.unallocatedExpense;
    }
  }

  totalExpense = round2(totalExpense);
  const categories = EXPENSE_CATEGORIES.map((key) => {
    const amount = round2(catSums[key]);
    const percent = totalExpense > 0 ? Math.round((amount / totalExpense) * 100) : 0;
    return { key, amount, percent };
  }).sort((a, b) => b.amount - a.amount);

  const today = parseDateKey(todayKey);
  const daysInMonth = getDaysInMonth(year, monthIndex);
  let avgDays = daysInMonth;
  if (year === today.year && monthIndex === today.monthIndex) {
    avgDays = Math.max(1, today.day);
  } else if (year > today.year || (year === today.year && monthIndex > today.monthIndex)) {
    avgDays = daysInMonth;
  }
  const avgPerDay = totalExpense > 0 ? round2(totalExpense / avgDays) : 0;

  return {
    totalExpense,
    categories,
    maxExpenseDay,
    avgPerDay,
    avgDays,
  };
}

export function getBalanceBreakdown(state, todayKey = getTodayKey()) {
  const base = Number(state.baseBalance) || 0;
  let beforeTodayNet = 0;
  let todayIncome = 0;
  let todayExpense = 0;

  for (const [key, record] of Object.entries(state.days || {})) {
    const s = getDaySummary(record);
    if (key < todayKey) {
      beforeTodayNet += s.totalIncome - s.totalExpense;
    } else if (key === todayKey) {
      todayIncome = s.totalIncome;
      todayExpense = s.totalExpense;
    }
  }

  const balanceBeforeToday = round2(base + beforeTodayNet);
  const currentBalance = round2(balanceBeforeToday + todayIncome - todayExpense);
  return {
    balanceBeforeToday,
    todayIncome: round2(todayIncome),
    todayExpense: round2(todayExpense),
    currentBalance,
  };
}

/**
 * Strict daily limit rule:
 * Locked for the current calendar day using balance before today's expenses
 * divided by remaining days in the month (including today).
 * Does NOT shrink when today's expenses are added; only recalculated on a new day,
 * after an income/top-up, or when the user manually triggers refresh/balance update.
 */
export function computeDailyLimit(state, todayKey = getTodayKey(), { force = false } = {}) {
  const { year, monthIndex, day } = parseDateKey(todayKey);
  const daysInMonth = getDaysInMonth(year, monthIndex);
  const remainingDays = Math.max(1, daysInMonth - day + 1);
  const { balanceBeforeToday, todayIncome } = getBalanceBreakdown(state, todayKey);
  const basis = round2(balanceBeforeToday + todayIncome);
  const reserved = getReservedAmountForDate(state, todayKey);
  const available = Math.max(0, round2(basis - reserved));
  const amount = round2(available / remainingDays);

  const existing = state.dailyLimit;
  const isFreshMatch =
    existing &&
    existing.date === todayKey &&
    typeof existing.amount === 'number' &&
    existing.remainingDays === remainingDays &&
    existing.basis === basis &&
    existing.reserved === reserved &&
    existing.available === available;

  if (!force && isFreshMatch) {
    return existing;
  }

  return {
    date: todayKey,
    amount,
    basis,
    reserved,
    available,
    remainingDays,
    lockedAt: new Date().toISOString(),
  };
}

export function computeTodayProgressAndForecast(state, todayKey = getTodayKey()) {
  const limitObj = computeDailyLimit(state, todayKey, { force: false });
  const { currentBalance, todayExpense } = getBalanceBreakdown(state, todayKey);
  const dailyLimit = Math.max(0, round2(Number(limitObj.amount) || 0));
  const spentToday = Math.max(0, round2(todayExpense));

  let ratio = 0;
  if (dailyLimit > 0) ratio = spentToday / dailyLimit;
  else if (spentToday > 0) ratio = 1.01;

  const percent = Math.min(100, Math.max(0, Math.round(ratio * 100)));
  let status = 'ok';
  if (ratio > 1) status = 'over';
  else if (ratio > 0.75) status = 'warn';

  const isOverLimit = spentToday > dailyLimit;
  const remainingAfterToday = Math.max(0, limitObj.remainingDays - 1);
  const reserved = getReservedAmountForDate(state, todayKey);
  const currentAvailable = Math.max(0, round2(currentBalance - reserved));
  const tomorrowLimit = remainingAfterToday > 0
    ? round2(currentAvailable / remainingAfterToday)
    : null;

  return {
    spentToday,
    dailyLimit,
    percent,
    status,
    isOverLimit,
    remainingAfterToday,
    currentAvailable,
    tomorrowLimit,
  };
}

/**
 * Historical snapshot ("time machine") as of the end of dateKey.
 * Pure calculation: does not mutate state.dailyLimit.
 */
export function computeDateSnapshot(state, dateKey) {
  const { year, monthIndex } = parseDateKey(dateKey);
  const breakdown = getBalanceBreakdown(state, dateKey);
  const monthTotals = getMonthTotals(state.days, year, monthIndex, dateKey);
  const limitObj = computeDailyLimit(state, dateKey, { force: true });

  const dailyLimit = Math.max(0, round2(Number(limitObj.amount) || 0));
  const spentOnDay = Math.max(0, round2(breakdown.todayExpense));

  let ratio = 0;
  if (dailyLimit > 0) ratio = spentOnDay / dailyLimit;
  else if (spentOnDay > 0) ratio = 1.01;

  const percent = Math.min(100, Math.max(0, Math.round(ratio * 100)));
  let status = 'ok';
  if (ratio > 1) status = 'over';
  else if (ratio > 0.75) status = 'warn';

  const isOverLimit = spentOnDay > dailyLimit;
  const remainingAfterDay = Math.max(0, limitObj.remainingDays - 1);
  const reserved = getReservedAmountForDate(state, dateKey);
  const endOfDayAvailable = Math.max(0, round2(breakdown.currentBalance - reserved));
  const nextDayLimit = remainingAfterDay > 0
    ? round2(endOfDayAvailable / remainingAfterDay)
    : null;

  return {
    dateKey,
    balance: breakdown.currentBalance,
    monthTotals,
    dailyLimit: limitObj,
    progress: {
      spentToday: spentOnDay,
      dailyLimit,
      percent,
      status,
      isOverLimit,
      remainingAfterToday: remainingAfterDay,
      currentAvailable: endOfDayAvailable,
      tomorrowLimit: nextDayLimit,
    },
  };
}

export function isDayRecordEmpty(record) {
  if (!record) return true;
  const hasQuick =
    (typeof record.quickExpense === 'number' && record.quickExpense > 0) ||
    (typeof record.quickIncome === 'number' && record.quickIncome > 0);
  const hasItems = Array.isArray(record.items) && record.items.length > 0;
  return !hasQuick && !hasItems;
}

export function createEmptyDay(dateKey) {
  return {
    date: dateKey,
    quickExpense: null,
    quickIncome: null,
    items: [],
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeDeletedDays(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, ts] of Object.entries(raw)) {
    if (!DATE_KEY_RE.test(key)) continue;
    const ms = typeof ts === 'string' ? Date.parse(ts) : Number(ts);
    if (Number.isFinite(ms) && ms > 0) {
      out[key] = new Date(ms).toISOString();
    }
  }
  return out;
}

export function createDefaultState(todayKey = getTodayKey()) {
  const state = {
    version: 1,
    lang: 'ru',
    baseBalance: 0,
    baseBalanceUpdatedAt: null,
    reservedAmount: 0,
    reservedHistory: [],
    reservedAmountUpdatedAt: null,
    quickTemplates: cloneDefaultTemplates(),
    quickTemplatesUpdatedAt: null,
    dailyLimit: null,
    days: {},
    deletedDays: {},
    updatedAt: new Date(0).toISOString(),
  };
  state.dailyLimit = computeDailyLimit(state, todayKey, { force: true });
  return state;
}

export function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function generateSyncKey() {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return 'fc_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function mergeStates(local, remote, fallbackDate = getTodayKey()) {
  if (!remote || typeof remote !== 'object') return local;
  if (!local || typeof local !== 'object') return remote;

  const localDeleted = normalizeDeletedDays(local.deletedDays);
  const remoteDeleted = normalizeDeletedDays(remote.deletedDays);
  const mergedDays = {};
  const mergedDeletedDays = {};

  const allKeys = new Set([
    ...Object.keys(local.days || {}),
    ...Object.keys(remote.days || {}),
    ...Object.keys(localDeleted),
    ...Object.keys(remoteDeleted),
  ]);

  for (const key of allKeys) {
    const lDay = local.days?.[key];
    const rDay = remote.days?.[key];
    const lDayTime = lDay ? (Date.parse(lDay.updatedAt || 0) || 0) : -1;
    const rDayTime = rDay ? (Date.parse(rDay.updatedAt || 0) || 0) : -1;
    const lDelTime = localDeleted[key] ? (Date.parse(localDeleted[key]) || 0) : -1;
    const rDelTime = remoteDeleted[key] ? (Date.parse(remoteDeleted[key]) || 0) : -1;

    const latestDelTime = Math.max(lDelTime, rDelTime);
    const latestDayTime = Math.max(lDayTime, rDayTime);

    // Tombstone wins if deletion is newer than (or equal to) the latest live day record
    if (latestDelTime >= 0 && latestDelTime >= latestDayTime) {
      mergedDeletedDays[key] = new Date(latestDelTime).toISOString();
      continue;
    }

    if (lDay && !rDay) {
      mergedDays[key] = lDay;
    } else if (!lDay && rDay) {
      mergedDays[key] = rDay;
    } else if (lDay && rDay) {
      // On exact timestamp tie, prefer local so recent local edits are not overwritten
      mergedDays[key] = rDayTime > lDayTime ? rDay : lDay;
    }
  }

  const lBaseTime = Date.parse(local.baseBalanceUpdatedAt || local.updatedAt || 0) || 0;
  const rBaseTime = Date.parse(remote.baseBalanceUpdatedAt || remote.updatedAt || 0) || 0;
  const useRemoteBase = rBaseTime > lBaseTime;

  const lReservedTime = Date.parse(local.reservedAmountUpdatedAt || local.updatedAt || 0) || 0;
  const rReservedTime = Date.parse(remote.reservedAmountUpdatedAt || remote.updatedAt || 0) || 0;
  const useRemoteReserved = rReservedTime > lReservedTime;
  const chosenReservedSource = useRemoteReserved ? remote : local;
  const mergedReservedHistory = normalizeReservedHistory(
    chosenReservedSource.reservedHistory,
    chosenReservedSource.reservedAmount,
    fallbackDate
  );
  const mergedReservedAmount = mergedReservedHistory.length > 0
    ? getReservedAmountForDate(mergedReservedHistory, fallbackDate)
    : Math.max(0, round2(Number(chosenReservedSource.reservedAmount) || 0));

  const lTplTime = Date.parse(local.quickTemplatesUpdatedAt || local.updatedAt || 0) || 0;
  const rTplTime = Date.parse(remote.quickTemplatesUpdatedAt || remote.updatedAt || 0) || 0;
  const useRemoteTpl = Array.isArray(remote.quickTemplates) && rTplTime > lTplTime;

  const lLimitTime = Date.parse(local.dailyLimit?.lockedAt || 0) || 0;
  const rLimitTime = Date.parse(remote.dailyLimit?.lockedAt || 0) || 0;

  return {
    version: 1,
    lang: local.lang || remote.lang || 'ru',
    baseBalance: useRemoteBase ? (Number(remote.baseBalance) || 0) : (Number(local.baseBalance) || 0),
    baseBalanceUpdatedAt: useRemoteBase
      ? (remote.baseBalanceUpdatedAt || remote.updatedAt || null)
      : (local.baseBalanceUpdatedAt || local.updatedAt || null),
    reservedAmount: mergedReservedAmount,
    reservedHistory: mergedReservedHistory,
    reservedAmountUpdatedAt: useRemoteReserved
      ? (remote.reservedAmountUpdatedAt || remote.updatedAt || null)
      : (local.reservedAmountUpdatedAt || local.updatedAt || null),
    quickTemplates: normalizeQuickTemplates(
      useRemoteTpl ? remote.quickTemplates : local.quickTemplates
    ),
    quickTemplatesUpdatedAt: useRemoteTpl
      ? (remote.quickTemplatesUpdatedAt || remote.updatedAt || null)
      : (local.quickTemplatesUpdatedAt || local.updatedAt || null),
    dailyLimit: rLimitTime > lLimitTime ? remote.dailyLimit : local.dailyLimit,
    days: mergedDays,
    deletedDays: mergedDeletedDays,
    updatedAt: new Date(
      Math.max(Date.parse(local.updatedAt || 0) || 0, Date.parse(remote.updatedAt || 0) || 0, Date.now())
    ).toISOString(),
  };
}
