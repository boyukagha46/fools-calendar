import { normalizeCategory } from './logic.js';

export const DICT = {
  ru: {
    appTitle: "Fool's Calendar",
    settings: 'Настройки',
    calculator: 'Калькулятор',
    close: 'Закрыть',
    save: 'Сохранить',
    cancel: 'Отменить',
    delete: 'Удалить',
    edit: 'Изменить',
    add: 'Добавить',
    clear: 'Очистить',
    copy: 'Копировать',
    weekdays: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'],
    months: [
      'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
      'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
    ],
    monthsGenitive: [
      'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
      'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
    ],
    balance: 'Баланс',
    dailyLimit: 'Можно тратить в день',
    dailyLimitFormula: '{basis} ÷ {remaining} дн.',
    dailyLimitReservedFormula: 'Доступно: {available} ₼ (÷ {remaining} дн.)',
    dailyLimitAvailableZero: 'Доступно: 0.00 ₼',
    availableLabel: 'Доступно',
    forecastTomorrow: 'С завтра: по {amount} ₼/дн. (на {days} дн.)',
    forecastNextDay: 'Со след. дня: по {amount} ₼/дн. (на {days} дн.)',
    snapshotAsOf: 'На {date}',
    resetToToday: 'Сбросить на сегодня',
    openDay: 'Открыть день',
    reservedLabel: 'Отложено',
    reservedInputLabel: 'Отложить (резерв, ₼)',
    reserveDateLabel: 'Действует с даты',
    reserveHistoryFrom: 'с {date}',
    applyReserve: 'Применить',
    reservedHint: 'Не учитывается в дневном лимите, но остаётся на общем балансе.',
    toastReserveUpdated: 'Резерв обновлён',
    toastReserveDeleted: 'Запись резерва удалена',
    toastInvalidReserve: 'Введите сумму резерва 0 или больше',
    templateBus: 'Автобус',
    templateMetro: 'Метро',
    settingsTemplatesSection: 'Быстрые шаблоны',
    templateTitlePlaceholder: 'Название (напр. Кофе)',
    addTemplate: 'Добавить',
    noTemplates: 'Шаблонов пока нет',
    toastTemplateAdded: '{title} {amount}',
    toastTemplateSaved: 'Шаблон добавлен',
    toastTemplateDeleted: 'Шаблон удалён',
    statsTitle: 'Статистика',
    statsEmpty: 'За этот месяц расходов пока нет',
    statsTotalExpenses: 'Всего расходов',
    statsMaxDay: 'Самый дорогой день',
    statsAvgDay: 'Средний расход в день',
    statsAvgBasis: '{total} ÷ {days} дн.',
    dailyLimitNegative: 'Лимит исчерпан',
    spentMonth: 'Потрачено',
    incomeMonth: 'Получено',
    refreshBalance: 'Обновить баланс',
    refreshLimitBtn: 'Пересчитать лимит',
    modeQuick: 'Быстрый ввод',
    modeDetail: 'Детальная разбивка',
    expense: 'Расход',
    income: 'Доход',
    amount: 'Сумма',
    amountPlaceholder: '0.00',
    quickHint: 'Общий итог дня. Можно ввести выражение, например 4+2.5+0.6.',
    quickSaved: 'Итог дня сохранён',
    quickCleared: 'Быстрый итог очищен',
    itemTitle: 'Название',
    itemTitlePlaceholder: 'Название (Автобус, Кофе...)',
    category: 'Категория',
    categories: {
      transport: 'Транспорт',
      food: 'Еда',
      fun: 'Развлечения',
      income: 'Доход',
      other: 'Другое',
    },
    addItem: 'Добавить позицию',
    updateItem: 'Сохранить изменения',
    unallocated: 'Нераспределено',
    noItems: 'Позиций пока нет',
    totalForDay: 'Итого за день',
    quickTotalLabel: 'Быстрый итог',
    toastDeleted: 'Запись удалена',
    toastRestored: 'Восстановлено',
    toastLimitUpdated: 'Дневной лимит пересчитан',
    toastInvalidAmount: 'Введите корректную сумму больше 0',
    toastBalanceUpdated: 'Баланс обновлён',
    toastExported: 'Резервная копия скачана',
    toastImported: 'Данные импортированы',
    toastImportError: 'Неверный формат JSON-файла',
    toastSyncOk: 'Синхронизация завершена',
    toastSyncErr: 'Ошибка синхронизации: {msg}',
    toastSyncMissing: 'Заполните URL, Anon Key и Sync Key',
    toastKeyCopied: 'Sync Key скопирован',
    toastCopied: 'Скопировано',
    calcError: 'Ошибка',
    settingsTitle: 'Настройки',
    settingsBalanceSection: 'Баланс',
    currentBalanceInput: 'Задать текущий баланс (₼)',
    applyBalance: 'Применить баланс',
    settingsBalanceHint: 'Подкорректирует начальную точку и пересчитает дневной лимит на сегодня.',
    settingsDataSection: 'Резервная копия (офлайн)',
    exportJson: 'Экспорт JSON',
    importJson: 'Импорт JSON',
    settingsSyncSection: 'Облачная синхронизация (Supabase)',
    supabaseUrl: 'Supabase URL',
    supabaseKey: 'Supabase Anon Key',
    syncKey: 'Sync Key (общий для ПК и Android)',
    generateKey: 'Сгенерировать',
    copyKey: 'Копировать',
    autoSync: 'Автосинхронизация при изменениях',
    syncNow: 'Синхронизировать сейчас',
    saveSync: 'Сохранить настройки',
    syncNever: 'Ещё не синхронизировалось',
    syncLast: 'Последняя синхронизация: {time}',
    syncSetupNote: 'SQL-схема находится в файле supabase/schema.sql.',
  },
  en: {
    appTitle: "Fool's Calendar",
    settings: 'Settings',
    calculator: 'Calculator',
    close: 'Close',
    save: 'Save',
    cancel: 'Undo',
    delete: 'Delete',
    edit: 'Edit',
    add: 'Add',
    clear: 'Clear',
    copy: 'Copy',
    weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    months: [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ],
    monthsGenitive: [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ],
    balance: 'Balance',
    dailyLimit: 'Daily limit',
    dailyLimitFormula: '{basis} ÷ {remaining} d.',
    dailyLimitReservedFormula: 'Available: {available} ₼ (÷ {remaining} d.)',
    dailyLimitAvailableZero: 'Available: 0.00 ₼',
    availableLabel: 'Available',
    forecastTomorrow: 'From tomorrow: {amount} ₼/d. ({days} d. left)',
    forecastNextDay: 'Next day: {amount} ₼/d. ({days} d. left)',
    snapshotAsOf: 'As of {date}',
    resetToToday: 'Back to today',
    openDay: 'Open day',
    reservedLabel: 'Reserved',
    reservedInputLabel: 'Set aside (reserve, ₼)',
    reserveDateLabel: 'Effective from',
    reserveHistoryFrom: 'from {date}',
    applyReserve: 'Apply',
    reservedHint: 'Excluded from the daily limit while staying in your total balance.',
    toastReserveUpdated: 'Reserve updated',
    toastReserveDeleted: 'Reserve entry removed',
    toastInvalidReserve: 'Enter a reserve amount of 0 or more',
    templateBus: 'Bus',
    templateMetro: 'Metro',
    settingsTemplatesSection: 'Quick templates',
    templateTitlePlaceholder: 'Title (e.g. Coffee)',
    addTemplate: 'Add',
    noTemplates: 'No templates yet',
    toastTemplateAdded: '{title} {amount}',
    toastTemplateSaved: 'Template added',
    toastTemplateDeleted: 'Template removed',
    statsTitle: 'Analytics',
    statsEmpty: 'No expenses recorded for this month',
    statsTotalExpenses: 'Total expenses',
    statsMaxDay: 'Highest spending day',
    statsAvgDay: 'Average per day',
    statsAvgBasis: '{total} ÷ {days} d.',
    dailyLimitNegative: 'Over budget',
    spentMonth: 'Spent',
    incomeMonth: 'Received',
    refreshBalance: 'Refresh balance',
    refreshLimitBtn: 'Recalculate limit',
    modeQuick: 'Quick entry',
    modeDetail: 'Breakdown',
    expense: 'Expense',
    income: 'Income',
    amount: 'Amount',
    amountPlaceholder: '0.00',
    quickHint: 'Day total. Simple expressions like 4+2.5+0.6 work too.',
    quickSaved: 'Day total saved',
    quickCleared: 'Quick total cleared',
    itemTitle: 'Title',
    itemTitlePlaceholder: 'Title (Bus, Coffee...)',
    category: 'Category',
    categories: {
      transport: 'Transport',
      food: 'Food',
      fun: 'Fun',
      income: 'Income',
      other: 'Other',
    },
    addItem: 'Add item',
    updateItem: 'Save changes',
    unallocated: 'Unallocated',
    noItems: 'No items yet',
    totalForDay: 'Day total',
    quickTotalLabel: 'Quick total',
    toastDeleted: 'Entry deleted',
    toastRestored: 'Restored',
    toastLimitUpdated: 'Daily limit recalculated',
    toastInvalidAmount: 'Enter a valid amount greater than 0',
    toastBalanceUpdated: 'Balance updated',
    toastExported: 'Backup downloaded',
    toastImported: 'Data imported',
    toastImportError: 'Invalid JSON backup file',
    toastSyncOk: 'Sync complete',
    toastSyncErr: 'Sync failed: {msg}',
    toastSyncMissing: 'Fill in URL, Anon Key, and Sync Key',
    toastKeyCopied: 'Sync Key copied',
    toastCopied: 'Copied',
    calcError: 'Error',
    settingsTitle: 'Settings',
    settingsBalanceSection: 'Balance',
    currentBalanceInput: 'Set current balance (₼)',
    applyBalance: 'Apply balance',
    settingsBalanceHint: 'Adjusts the starting baseline and recalculates today’s daily limit.',
    settingsDataSection: 'Offline backup',
    exportJson: 'Export JSON',
    importJson: 'Import JSON',
    settingsSyncSection: 'Cloud sync (Supabase)',
    supabaseUrl: 'Supabase URL',
    supabaseKey: 'Supabase Anon Key',
    syncKey: 'Sync Key (shared across PC & Android)',
    generateKey: 'Generate',
    copyKey: 'Copy',
    autoSync: 'Auto-sync on changes',
    syncNow: 'Sync now',
    saveSync: 'Save settings',
    syncNever: 'Not synced yet',
    syncLast: 'Last sync: {time}',
    syncSetupNote: 'SQL schema is located in supabase/schema.sql.',
  },
};

export const CURRENCY_SYMBOL = '₼';

export function t(lang, key, params = null) {
  const dict = DICT[lang] || DICT.ru;
  const parts = key.split('.');
  let val = dict;
  for (const p of parts) val = val?.[p];
  if (typeof val !== 'string') return key;
  if (!params) return val;
  return val.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? `{${k}}`));
}

export function getCategoryLabel(lang, rawCategory) {
  const normalized = normalizeCategory(rawCategory);
  return t(lang, `categories.${normalized}`);
}

export function getTemplateDisplayTitle(lang, tpl) {
  if (!tpl) return '';
  if (tpl.id === 'tpl-bus' && (tpl.title === 'Автобус' || tpl.title === 'Bus')) {
    return t(lang, 'templateBus');
  }
  if (tpl.id === 'tpl-metro' && (tpl.title === 'Метро' || tpl.title === 'Metro')) {
    return t(lang, 'templateMetro');
  }
  return tpl.title || getCategoryLabel(lang, tpl.category);
}

export function formatMoney(amount, { signed = false, showSymbol = true, compact = false } = {}) {
  const n = Number.isFinite(amount) ? Math.round((amount + Number.EPSILON) * 100) / 100 : 0;
  const abs = Math.abs(n);
  const str = compact
    ? (Number.isInteger(abs) ? String(abs) : String(abs))
    : abs.toFixed(2).replace(/\.00$/, '');
  let sign = '';
  if (signed) {
    if (n > 0) sign = '+';
    else if (n < 0) sign = '-';
  } else if (n < 0) {
    sign = '-';
  }
  return showSymbol ? `${sign}${str} ${CURRENCY_SYMBOL}` : `${sign}${str}`;
}

export function formatFullDate(dateKey, lang) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dict = DICT[lang] || DICT.ru;
  if (lang === 'en') {
    return `${dict.monthsGenitive[m - 1]} ${d}, ${y}`;
  }
  return `${d} ${dict.monthsGenitive[m - 1]} ${y}`;
}

export function formatShortDate(dateKey, lang) {
  const [, m, d] = dateKey.split('-').map(Number);
  const dict = DICT[lang] || DICT.ru;
  if (lang === 'en') return `${dict.months[m - 1].slice(0, 3)} ${d}`;
  return `${d} ${dict.monthsGenitive[m - 1].slice(0, 3)}`;
}
