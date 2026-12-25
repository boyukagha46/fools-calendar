import assert from 'node:assert/strict';
import {
  CATEGORIES,
  computeDailyLimit,
  computeDateSnapshot,
  computeTodayProgressAndForecast,
  createDefaultState,
  evaluateExpression,
  getBalanceBreakdown,
  getCategoriesForType,
  getDaySummary,
  getDaysInMonth,
  getExpenseBadgeStyle,
  getExpenseColor,
  getIncomeBadgeStyle,
  getIncomeColor,
  getMonthAnalytics,
  getMonthGrid,
  getMonthTotals,
  getReservedAmountForDate,
  mergeStates,
  normalizeCategory,
  normalizeDeletedDays,
  normalizeQuickTemplates,
  normalizeReservedHistory,
  parseAmount,
  removeReservedHistoryEntry,
  shiftDateKey,
  upsertReservedHistory,
} from '../js/logic.js';
import { DICT, formatMoney, getCategoryLabel, getTemplateDisplayTitle } from '../js/i18n.js';

// 1. Generalized categories & legacy mapping
assert.deepEqual(CATEGORIES, ['transport', 'food', 'fun', 'income', 'other']);
assert.equal(normalizeCategory('scholarship'), 'income');
assert.equal(normalizeCategory('stipend'), 'income');
assert.equal(normalizeCategory('bus'), 'transport');
assert.equal(normalizeCategory('unknown_cat'), 'other');
assert.equal(getCategoryLabel('ru', 'scholarship'), 'Доход');
assert.equal(getCategoryLabel('en', 'scholarship'), 'Income');
assert.equal(getCategoryLabel('ru', 'bus'), 'Транспорт');
assert.equal(getCategoryLabel('en', 'bus'), 'Transport');
assert.equal(getCategoryLabel('ru', 'fun'), 'Развлечения');
assert.equal(getCategoryLabel('en', 'fun'), 'Fun');
assert.deepEqual(getCategoriesForType('income'), ['income', 'other']);
assert.deepEqual(getCategoriesForType('expense'), ['transport', 'food', 'fun', 'other']);
assert.equal(DICT.ru.appTitle, "Fool's Calendar");
assert.equal(DICT.en.appTitle, "Fool's Calendar");

// Day navigation helper
assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01');
assert.equal(shiftDateKey('2026-01-01', -1), '2025-12-31');

// Badge contrast styles
assert.deepEqual(getIncomeBadgeStyle(50), { bg: '#86efac', text: '#052e16' });
assert.deepEqual(getIncomeBadgeStyle(156), { bg: '#16a34a', text: '#ffffff' });
assert.deepEqual(getExpenseBadgeStyle(2), { bg: '#3f3f46', text: '#f4f4f5' });
assert.deepEqual(getExpenseBadgeStyle(4.5), { bg: '#fca5a5', text: '#3b0808' });
assert.deepEqual(getExpenseBadgeStyle(8), { bg: '#f87171', text: '#2b0606' });
assert.deepEqual(getExpenseBadgeStyle(15), { bg: '#ef4444', text: '#ffffff' });
assert.deepEqual(getExpenseBadgeStyle(25), { bg: '#e11d48', text: '#ffffff' });
assert.equal(getCategoryLabel('ru', 'something_random'), 'Другое');
assert.equal(getCategoryLabel('en', 'something_random'), 'Other');

// 2. Expression evaluator (calculator & inline amounts)
assert.equal(evaluateExpression('12.1 + 1.4'), 13.5);
assert.equal(evaluateExpression('4+2.5+0.6'), 7.1);
assert.equal(evaluateExpression('100 + 10%'), 110);
assert.equal(evaluateExpression('100 - 15%'), 85);
assert.equal(evaluateExpression('50 ÷ 4'), 12.5);
assert.equal(evaluateExpression('3 × 2,5'), 7.5);
assert.equal(evaluateExpression('10 / 3'), 3.33);
assert.equal(evaluateExpression('10 / 0'), null);
assert.equal(evaluateExpression('12 +'), null);
assert.equal(evaluateExpression('alert(1)'), null);

// 3. Color gradients (calendar grid)
assert.equal(getIncomeColor(50), '#86efac');
assert.equal(getIncomeColor(50.01), '#22c55e');
assert.equal(getIncomeColor(156), '#22c55e');

assert.equal(getExpenseColor(0.6), '#d4d4d8');
assert.equal(getExpenseColor(3), '#d4d4d8');
assert.equal(getExpenseColor(3.01), '#fca5a5');
assert.equal(getExpenseColor(5), '#fca5a5');
assert.equal(getExpenseColor(5.01), '#f87171');
assert.equal(getExpenseColor(10), '#f87171');
assert.equal(getExpenseColor(10.01), '#ef4444');
assert.equal(getExpenseColor(20), '#ef4444');
assert.equal(getExpenseColor(20.01), '#e11d48');

// 4. Amount parsing (supports expressions too)
assert.equal(parseAmount('12,5'), 12.5);
assert.equal(parseAmount('-0.6', { allowNegative: true }), -0.6);
assert.equal(parseAmount('+156'), 156);
assert.equal(parseAmount('4+2.5+0.6'), 7.1);
assert.equal(parseAmount('0'), null);
assert.equal(parseAmount('abc'), null);
assert.equal(parseAmount('0', { allowZero: true }), 0);

// 5. Quick + detailed breakdown & unallocated amount
const s1 = getDaySummary({
  quickExpense: 25,
  quickIncome: 156,
  items: [{ id: '1', type: 'expense', title: 'Кофе', amount: 4, category: 'food' }],
});
assert.equal(s1.totalExpense, 25);
assert.equal(s1.totalIncome, 156);
assert.equal(s1.unallocatedExpense, 21);
assert.equal(s1.unallocatedIncome, 156);

// 6. Strict fixed daily limit rule
const state = createDefaultState('2026-12-25');
state.baseBalance = 700;
state.dailyLimit = computeDailyLimit(state, '2026-12-25', { force: true });
assert.equal(state.dailyLimit.remainingDays, 7);
assert.equal(state.dailyLimit.amount, 100);

state.days['2026-12-25'] = {
  date: '2026-12-25',
  quickExpense: 25,
  quickIncome: null,
  items: [],
  updatedAt: '2026-12-25T10:00:00.000Z',
};
assert.equal(getBalanceBreakdown(state, '2026-12-25').currentBalance, 675);
state.dailyLimit = computeDailyLimit(state, '2026-12-25', { force: false });
assert.equal(state.dailyLimit.amount, 100);

state.days['2026-12-25'].quickIncome = 140;
state.dailyLimit = computeDailyLimit(state, '2026-12-25', { force: true });
assert.equal(state.dailyLimit.amount, 120);

state.dailyLimit = computeDailyLimit(state, '2026-12-26', { force: false });
assert.equal(state.dailyLimit.remainingDays, 6);
assert.equal(state.dailyLimit.amount, 135.83);

// 7. Monday-first month grid
const grid = getMonthGrid(2026, 11, '2026-12-25');
assert.equal(grid[0].key, '2026-11-30');
assert.equal(grid[1].key, '2026-12-01');
assert.equal(grid.find((c) => c.key === '2026-12-25')?.isToday, true);

// 8. RU/EN key parity & money formatting
assert.deepEqual(Object.keys(DICT.ru).sort(), Object.keys(DICT.en).sort());
assert.deepEqual(Object.keys(DICT.ru.categories).sort(), Object.keys(DICT.en.categories).sort());
assert.equal(formatMoney(156, { signed: true, showSymbol: false, compact: true }), '+156');
assert.equal(formatMoney(-0.6, { signed: true, showSymbol: false, compact: true }), '-0.6');

// 9. Merge states
const merged = mergeStates(
  {
    baseBalance: 100,
    updatedAt: '2026-12-25T10:00:00.000Z',
    days: { '2026-12-24': { quickExpense: 5, updatedAt: '2026-12-24T12:00:00.000Z' } },
  },
  {
    baseBalance: 200,
    updatedAt: '2026-12-25T11:00:00.000Z',
    days: {
      '2026-12-24': { quickExpense: 9, updatedAt: '2026-12-24T13:00:00.000Z' },
      '2026-12-23': { quickIncome: 50, updatedAt: '2026-12-23T09:00:00.000Z' },
    },
  }
);
assert.equal(merged.baseBalance, 200);
assert.equal(merged.days['2026-12-24'].quickExpense, 9);
assert.equal(merged.days['2026-12-23'].quickIncome, 50);

// 10. Reserved amount (Отложить / Резерв)
const resState = createDefaultState('2026-12-25'); // 7 days remaining
resState.baseBalance = 193.96;
resState.reservedAmount = 50;
resState.dailyLimit = computeDailyLimit(resState, '2026-12-25', { force: true });
assert.equal(resState.dailyLimit.remainingDays, 7);
assert.equal(resState.dailyLimit.basis, 193.96);
assert.equal(resState.dailyLimit.reserved, 50);
assert.equal(resState.dailyLimit.available, 143.96);
assert.equal(resState.dailyLimit.amount, 20.57);
assert.equal(getBalanceBreakdown(resState, '2026-12-25').currentBalance, 193.96);

// Expense today must NOT reduce locked daily limit with reserve
resState.days['2026-12-25'] = {
  date: '2026-12-25',
  quickExpense: 15,
  quickIncome: null,
  items: [],
  updatedAt: '2026-12-25T12:00:00.000Z',
};
assert.equal(getBalanceBreakdown(resState, '2026-12-25').currentBalance, 178.96);
resState.dailyLimit = computeDailyLimit(resState, '2026-12-25', { force: false });
assert.equal(resState.dailyLimit.amount, 20.57);

// Reserve >= balance -> limit clamps to 0 (no negative)
resState.reservedAmount = 250;
resState.dailyLimit = computeDailyLimit(resState, '2026-12-25', { force: true });
assert.equal(resState.dailyLimit.available, 0);
assert.equal(resState.dailyLimit.amount, 0);

// Merge keeps newer reservedAmount
const mergedRes = mergeStates(
  { baseBalance: 100, reservedAmount: 20, reservedAmountUpdatedAt: '2026-12-25T10:00:00.000Z', days: {} },
  { baseBalance: 100, reservedAmount: 50, reservedAmountUpdatedAt: '2026-12-25T11:00:00.000Z', days: {} }
);
assert.equal(mergedRes.reservedAmount, 50);

// 11. Quick templates (default, empty preservation, RU/EN display, merge)
const defTpls = normalizeQuickTemplates(undefined);
assert.equal(defTpls.length, 2);
assert.equal(getTemplateDisplayTitle('ru', defTpls[0]), 'Автобус');
assert.equal(getTemplateDisplayTitle('en', defTpls[0]), 'Bus');
assert.equal(getTemplateDisplayTitle('ru', defTpls[1]), 'Метро');
assert.equal(getTemplateDisplayTitle('en', defTpls[1]), 'Metro');
assert.deepEqual(normalizeQuickTemplates([]), []);
const mergedTpl = mergeStates(
  {
    baseBalance: 0,
    quickTemplates: defTpls,
    quickTemplatesUpdatedAt: '2026-12-25T10:00:00.000Z',
    days: {},
  },
  {
    baseBalance: 0,
    quickTemplates: [{ id: 'c1', title: 'Кофе', amount: 4, category: 'food', type: 'expense' }],
    quickTemplatesUpdatedAt: '2026-12-25T11:00:00.000Z',
    days: {},
  }
);
assert.equal(mergedTpl.quickTemplates.length, 1);
assert.equal(mergedTpl.quickTemplates[0].title, 'Кофе');

// 12. Month analytics
const statsDays = {
  '2026-12-01': {
    items: [
      { id: '1', type: 'expense', title: 'Автобус', amount: 10, category: 'transport' },
      { id: '2', type: 'expense', title: 'Обед', amount: 40, category: 'food' },
      { id: '3', type: 'income', title: 'Стипендия', amount: 100, category: 'income' },
    ],
  },
  '2026-12-05': {
    quickExpense: 60,
    items: [
      { id: '4', type: 'expense', title: 'Кино', amount: 20, category: 'fun' },
    ],
  },
};
const analytics = getMonthAnalytics(statsDays, 2026, 11, '2026-12-25');
assert.equal(analytics.totalExpense, 110);
assert.equal(analytics.categories[0].key, 'food');
assert.equal(analytics.categories[0].amount, 40);
assert.equal(analytics.categories[0].percent, 36);
assert.equal(analytics.categories[1].key, 'other'); // 40 unallocated from 2026-12-05
assert.equal(analytics.categories[1].amount, 40);
assert.equal(analytics.maxExpenseDay.dateKey, '2026-12-05');
assert.equal(analytics.maxExpenseDay.amount, 60);
assert.equal(analytics.avgDays, 25);
assert.equal(analytics.avgPerDay, 4.4);

// 13. Today progress bar & live forecast for tomorrow
const pState = createDefaultState('2026-12-25'); // 7 days remaining (6 after today)
pState.baseBalance = 37.17;
pState.reservedAmount = 0;
pState.dailyLimit = computeDailyLimit(pState, '2026-12-25', { force: true }); // 5.31/day
pState.days['2026-12-25'] = { quickExpense: 2.2, items: [] };
let prog = computeTodayProgressAndForecast(pState, '2026-12-25');
assert.equal(prog.dailyLimit, 5.31);
assert.equal(prog.spentToday, 2.2);
assert.equal(prog.status, 'ok');
assert.equal(prog.isOverLimit, false);
assert.equal(prog.remainingAfterToday, 6);
assert.equal(prog.tomorrowLimit, 5.83);

// Warn band (75%..100%)
pState.days['2026-12-25'].quickExpense = 4.5;
prog = computeTodayProgressAndForecast(pState, '2026-12-25');
assert.equal(prog.status, 'warn');
assert.equal(prog.isOverLimit, false);

// Overspend (> 100%) — locked daily limit stays 5.31, forecast drops immediately!
pState.days['2026-12-25'].quickExpense = 10;
prog = computeTodayProgressAndForecast(pState, '2026-12-25');
assert.equal(prog.dailyLimit, 5.31);
assert.equal(prog.percent, 100);
assert.equal(prog.status, 'over');
assert.equal(prog.isOverLimit, true);
assert.equal(prog.tomorrowLimit, 4.53);

// Last day of month -> remainingAfterToday === 0, tomorrowLimit === null
const lastDayState = createDefaultState('2026-12-31');
lastDayState.baseBalance = 50;
lastDayState.dailyLimit = computeDailyLimit(lastDayState, '2026-12-31', { force: true });
const lastProg = computeTodayProgressAndForecast(lastDayState, '2026-12-31');
assert.equal(lastProg.remainingAfterToday, 0);
assert.equal(lastProg.tomorrowLimit, null);

// 14. Historical date snapshot ("time machine")
const tmState = createDefaultState('2026-12-25');
tmState.baseBalance = 100;
tmState.reservedAmount = 20;
tmState.days = {
  '2026-12-05': { quickIncome: 200, quickExpense: 30, items: [] },
  '2026-12-14': { quickIncome: 50, quickExpense: 15, items: [] },
  '2026-12-20': { quickIncome: 0, quickExpense: 60, items: [] },
};
tmState.dailyLimit = computeDailyLimit(tmState, '2026-12-25', { force: true });
const lockedTodayLimit = tmState.dailyLimit.amount;

// Cumulative month totals up to Dec 14 exclude Dec 20
const partialMonth = getMonthTotals(tmState.days, 2026, 11, '2026-12-14');
assert.equal(partialMonth.income, 250);
assert.equal(partialMonth.expense, 45);

// Snapshot on Dec 14:
// balanceBeforeDay = 100 + (200 - 30) = 270; dayIncome = 50; dayExpense = 15
// end-of-day balance = 270 + 50 - 15 = 305
// basis for Dec 14 limit = 270 + 50 = 320; available = 320 - 20 = 300
// remainingDays on Dec 14 (31 - 14 + 1) = 18 -> dailyLimit = 300 / 18 = 16.67
const snap14 = computeDateSnapshot(tmState, '2026-12-14');
assert.equal(snap14.balance, 305);
assert.equal(snap14.monthTotals.income, 250);
assert.equal(snap14.monthTotals.expense, 45);
assert.equal(snap14.dailyLimit.remainingDays, 18);
assert.equal(snap14.dailyLimit.available, 300);
assert.equal(snap14.dailyLimit.amount, 16.67);
assert.equal(snap14.progress.spentToday, 15);
assert.equal(snap14.progress.dailyLimit, 16.67);
assert.equal(snap14.progress.status, 'warn'); // 15 / 16.67 ≈ 90%
assert.equal(snap14.progress.remainingAfterToday, 17);
assert.equal(snap14.progress.tomorrowLimit, 16.76); // (305 - 20) / 17 = 16.76
// Must not mutate today's locked dailyLimit
assert.equal(tmState.dailyLimit.amount, lockedTodayLimit);

// 15. Historical reserve (reservedHistory + migration + snapshot lookup)
assert.deepEqual(
  normalizeReservedHistory(undefined, 50, '2026-12-25'),
  [{ date: '2026-12-25', amount: 50 }]
);
assert.deepEqual(normalizeReservedHistory(undefined, 0, '2026-12-25'), []);

let rHist = [];
rHist = upsertReservedHistory(rHist, '2026-12-21', 50);
rHist = upsertReservedHistory(rHist, '2026-12-10', 20);
rHist = upsertReservedHistory(rHist, '2026-12-21', 60); // overwrite same date
assert.deepEqual(rHist, [
  { date: '2026-12-10', amount: 20 },
  { date: '2026-12-21', amount: 60 },
]);
assert.equal(getReservedAmountForDate(rHist, '2026-12-09'), 0);
assert.equal(getReservedAmountForDate(rHist, '2026-12-10'), 20);
assert.equal(getReservedAmountForDate(rHist, '2026-12-20'), 20);
assert.equal(getReservedAmountForDate(rHist, '2026-12-21'), 60);
assert.equal(getReservedAmountForDate(rHist, '2026-12-31'), 60);

// Snapshot respects historical reserve effective on selected date
const histState = createDefaultState('2026-12-25');
histState.baseBalance = 300;
histState.reservedHistory = [
  { date: '2026-12-21', amount: 100 },
  { date: '2026-12-24', amount: 0 },
];
histState.reservedAmount = 0;

// Dec 14: before reserve existed -> reserved = 0, available = 300
const snapBefore = computeDateSnapshot(histState, '2026-12-14');
assert.equal(snapBefore.dailyLimit.reserved, 0);
assert.equal(snapBefore.dailyLimit.available, 300);

// Dec 22: 100 reserve active -> available = 200, 10 days left -> 20/day
const snapDuring = computeDateSnapshot(histState, '2026-12-22');
assert.equal(snapDuring.dailyLimit.reserved, 100);
assert.equal(snapDuring.dailyLimit.available, 200);
assert.equal(snapDuring.dailyLimit.amount, 20);

// Dec 25: 0 reserve active -> available = 300
const snapAfterZero = computeDateSnapshot(histState, '2026-12-25');
assert.equal(snapAfterZero.dailyLimit.reserved, 0);
assert.equal(snapAfterZero.dailyLimit.available, 300);

// Remove entry
rHist = removeReservedHistoryEntry(rHist, '2026-12-21');
assert.deepEqual(rHist, [{ date: '2026-12-10', amount: 20 }]);

// Merge keeps newer reservedHistory
const mergedHist = mergeStates(
  {
    baseBalance: 100,
    reservedHistory: [{ date: '2026-12-10', amount: 20 }],
    reservedAmountUpdatedAt: '2026-12-25T10:00:00.000Z',
    days: {},
  },
  {
    baseBalance: 100,
    reservedHistory: [{ date: '2026-12-21', amount: 80 }],
    reservedAmountUpdatedAt: '2026-12-25T12:00:00.000Z',
    days: {},
  }
);
assert.deepEqual(mergedHist.reservedHistory, [{ date: '2026-12-21', amount: 80 }]);

// 16. Tombstones (deletedDays) prevent resurrection on Supabase pull/merge
const phoneDeleted = mergeStates(
  {
    baseBalance: 100,
    days: {},
    deletedDays: { '2026-12-10': '2026-12-25T12:00:00.000Z' },
  },
  {
    baseBalance: 100,
    days: {
      '2026-12-10': { quickExpense: 15, items: [], updatedAt: '2026-12-25T10:00:00.000Z' },
      '2026-12-11': { quickExpense: 5, items: [], updatedAt: '2026-12-25T10:00:00.000Z' },
    },
    deletedDays: {},
  },
  '2026-12-25'
);
assert.equal(phoneDeleted.days['2026-12-10'], undefined);
assert.equal(phoneDeleted.deletedDays['2026-12-10'], '2026-12-25T12:00:00.000Z');
assert.equal(phoneDeleted.days['2026-12-11'].quickExpense, 5);

// Re-adding a day with a newer updatedAt overrides an older tombstone
const readded = mergeStates(
  {
    baseBalance: 100,
    days: {
      '2026-12-10': { quickExpense: 7, items: [], updatedAt: '2026-12-25T13:00:00.000Z' },
    },
    deletedDays: {},
  },
  phoneDeleted,
  '2026-12-25'
);
assert.equal(readded.days['2026-12-10'].quickExpense, 7);
assert.equal(readded.deletedDays['2026-12-10'], undefined);

// normalizeDeletedDays ignores invalid keys/timestamps
assert.deepEqual(normalizeDeletedDays({ bad: '2026-12-25T10:00:00.000Z', '2026-12-01': 'nope' }), {});

// Exact timestamp tie prefers local edit
const tieMerged = mergeStates(
  { baseBalance: 10, days: { '2026-12-01': { quickExpense: 3, updatedAt: '2026-12-25T10:00:00.000Z' } } },
  { baseBalance: 20, days: { '2026-12-01': { quickExpense: 9, updatedAt: '2026-12-25T10:00:00.000Z' } } },
  '2026-12-25'
);
assert.equal(tieMerged.days['2026-12-01'].quickExpense, 3);

// 17. Calendar edge cases: leap year, empty calendar, negative balance
assert.equal(getDaysInMonth(2024, 1), 29);
assert.equal(getDaysInMonth(2026, 1), 28);
const emptyState = createDefaultState('2024-02-29');
const emptySnap = computeDateSnapshot(emptyState, '2024-02-29');
assert.equal(emptySnap.balance, 0);
assert.equal(emptySnap.dailyLimit.remainingDays, 1);
assert.equal(emptySnap.dailyLimit.amount, 0);
assert.equal(emptySnap.progress.tomorrowLimit, null);

const negState = createDefaultState('2026-12-25');
negState.baseBalance = -50;
negState.dailyLimit = computeDailyLimit(negState, '2026-12-25', { force: true });
assert.equal(negState.dailyLimit.available, 0);
assert.equal(negState.dailyLimit.amount, 0);

// 18. Regression: stale zero dailyLimit from fresh startup / Supabase merge
// Scenario: Dec 25, balance 183.96, spent today 10.00 (basis = 193.96),
// reserved = 146.82 -> tomorrow forecast = (183.96 - 146.82) / 6 = 6.19/day,
// today limit MUST recalculate to (193.96 - 146.82) / 7 = 6.73/day even with force: false.
const staleState = createDefaultState('2026-12-25');
staleState.dailyLimit = {
  date: '2026-12-25',
  amount: 0,
  basis: 0,
  reserved: 0,
  available: 0,
  remainingDays: 7,
  lockedAt: '2026-12-25T04:00:00.000Z',
};
staleState.baseBalance = 0;
staleState.reservedHistory = [{ date: '2026-12-21', amount: 146.82 }];
staleState.reservedAmount = 146.82;
staleState.days = {
  '2026-12-10': { quickIncome: 313.6, quickExpense: 119.64, items: [] },
  '2026-12-25': { quickIncome: 0, quickExpense: 10, items: [] },
};
staleState.dailyLimit = computeDailyLimit(staleState, '2026-12-25', { force: false });
assert.equal(staleState.dailyLimit.basis, 193.96);
assert.equal(staleState.dailyLimit.reserved, 146.82);
assert.equal(staleState.dailyLimit.available, 47.14);
assert.equal(staleState.dailyLimit.amount, 6.73);
const staleProg = computeTodayProgressAndForecast(staleState, '2026-12-25');
assert.equal(staleProg.dailyLimit, 6.73);
assert.equal(staleProg.spentToday, 10);
assert.equal(staleProg.status, 'over');
assert.equal(staleProg.tomorrowLimit, 6.19);

// Adding another expense today must NOT shrink the recalculated daily limit
const lockedTimestamp = staleState.dailyLimit.lockedAt;
staleState.days['2026-12-25'].quickExpense = 15;
const afterExpenseLimit = computeDailyLimit(staleState, '2026-12-25', { force: false });
assert.equal(afterExpenseLimit.amount, 6.73);
assert.equal(afterExpenseLimit.lockedAt, lockedTimestamp);

// 19. Sync config isolation: mergeStates() must never include or overwrite Supabase credentials
const syncConfigBackup = {
  url: 'https://demo.supabase.co',
  anonKey: 'anon-secret-key',
  syncKey: 'fc_1234567890abcdef',
  autoSync: true,
  lastSyncAt: '2026-12-25T05:00:00.000Z',
};
const mergedWithoutSyncConfig = mergeStates(
  createDefaultState('2026-12-25'),
  {
    ...createDefaultState('2026-12-25'),
    syncConfig: { url: '', anonKey: '', syncKey: '', autoSync: false },
    updatedAt: '2026-12-25T06:00:00.000Z',
  },
  '2026-12-25'
);
assert.equal(mergedWithoutSyncConfig.syncConfig, undefined);
assert.equal(syncConfigBackup.url, 'https://demo.supabase.co');
assert.equal(syncConfigBackup.autoSync, true);

console.log('ALL_TESTS_PASSED');
