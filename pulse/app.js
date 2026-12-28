(() => {
  'use strict';

  const SUPABASE_URL = 'https://cbhcfvbdeuntrjbhbdpq.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_KEfQWQNIMDusafNtee9VMQ_9Tsfq89C';
  const STORAGE_KEY = 'pulse-finance-v1';
  const CLOUD_TABLE = 'pulse_finance_state';
  const MONEY_FORMAT = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
  const CENTS_FORMAT = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const COMPACT_MONEY_FORMAT = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  const MONTHS_GENITIVE = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const PALETTE = ['#2f80ed', '#16a085', '#ef7f52', '#e0526f', '#745ce6', '#e0a12e', '#17a2b8', '#76839b'];
  const SOFT_PALETTE = ['#e8f3ff', '#e5f8f2', '#fff0e9', '#ffedf0', '#efebff', '#fff6df', '#e8f8fb', '#eef1f5'];

  const defaultCategories = [
    { id: 'food', name: 'Продукты', emoji: '🛒', color: PALETTE[0], soft: SOFT_PALETTE[0], enabled: true },
    { id: 'home', name: 'Квартира', emoji: '⌂', color: PALETTE[1], soft: SOFT_PALETTE[1], enabled: true },
    { id: 'subscriptions', name: 'Подписки', emoji: '▶', color: PALETTE[2], soft: SOFT_PALETTE[2], enabled: true },
    { id: 'health', name: 'Здоровье', emoji: '♡', color: PALETTE[3], soft: SOFT_PALETTE[3], enabled: true },
    { id: 'shopping', name: 'Покупки', emoji: '▢', color: PALETTE[4], soft: SOFT_PALETTE[4], enabled: true },
    { id: 'transport', name: 'Транспорт', emoji: '↗', color: PALETTE[5], soft: SOFT_PALETTE[5], enabled: true },
    { id: 'fun', name: 'Развлечения', emoji: '✦', color: PALETTE[6], soft: SOFT_PALETTE[6], enabled: true },
    { id: 'other', name: 'Другое', emoji: '•', color: PALETTE[7], soft: SOFT_PALETTE[7], enabled: true }
  ];

  const EXPENSE_SECTIONS = [
    { id: 'credit', name: 'Кредит', add: 'addCredit', action: 'Добавить платёж по кредиту' },
    { id: 'home', name: 'Квартира', add: 'addHome', action: 'Добавить трату на квартиру' },
    { id: 'other', name: 'Остальное' }
  ];

  function expenseSectionId(expense, categories = state.settings.categories) {
    if (EXPENSE_SECTIONS.some(section => section.id === expense.sectionId)) return expense.sectionId;
    const category = categories.find(item => item.id === expense.categoryId);
    const name = String(category?.name || '').trim().toLocaleLowerCase('ru-RU');
    if (expense.categoryId === 'home' || ['квартира', 'жильё', 'жилье'].includes(name)) return 'home';
    if (expense.categoryId === 'credit' || ['кредит', 'кредиты'].includes(name)) return 'credit';
    return 'other';
  }

  const now = new Date();
  // Keep salary-period attribution unchanged; the 3.0 overview opens the active period.
  function upcomingPayday(day) {
    const n = day.getDate();
    const month = toMonthKey(day);
    return { month: n > 22 ? addMonths(month, 1) : month, period: n <= 7 || n > 22 ? 'early' : 'late' };
  }
  let { month: selectedMonth, period: selectedPeriod } = periodForDate(toDateKey(now));
  let lastDay = toDateKey(now);
  let overviewDay = null;
  let selectedCategoryId = 'food';
  let state = loadState();
  let activeCloudAccountId = null;
  let accountGeneration = 0;
  let expenseDraft = null;
  let budgetDraft = null;
  let categoryDraftGeneration = 0;
  const localSaveError = 'Не удалось сохранить данные на устройстве. Проверь свободное место и попробуй ещё раз.';
  const changedAccountError = 'Аккаунт изменился. Закрой форму и открой её снова.';
  let supabaseClient = null;
  let currentUser = null;
  let syncTimer = null;
  let realtimeChannel = null;
  let syncInFlight = false;
  let localRevision = 0;
  let pendingPush = false;
  let cloudStatus = '';
  let resendAfter = 0;
  let suppressCloudPush = false;
  let toastTimer = null;
  let cloudInitPromise = null;
  const sessionKey = 'sb-' + new URL(SUPABASE_URL).hostname.split('.')[0] + '-auth-token';
  let reconnectTimer, retryDelay = 2000;
  let authBusy = false;
  let recoveryClient = null;
  let recoveryAfter = 0;
  let activeScreen = 'overview';
  let historyFilter = 'all';
  let historyLimit = 10;
  let historyExpanded = false;
  let theme = 'dark';
  try { theme = localStorage.getItem('pulse-ui-theme') === 'light' ? 'light' : 'dark'; } catch {}
  const screenScroll = new Map();

  const $ = id => document.getElementById(id);
  const qsa = selector => Array.from(document.querySelectorAll(selector));


  const ICONS = {pulse:'<path d="M2 12h5l3-7 4 14 3-7h5"/>',home:'<path d="m3 10 9-7 9 7v10H15v-6H9v6H3Z"/>',list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',credit:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h3"/>',chart:'<path d="M4 20V10M12 20V4M20 20v-6"/>',plus:'<path d="M12 5v14M5 12h14"/>',chevron:'<path d="m9 5 7 7-7 7"/>',left:'<path d="m15 5-7 7 7 7"/>',check:'<path d="m5 12 4 4L19 6"/>',edit:'<path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-4-4L5 15Z"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',health:'<path d="M12 20s-8-5-8-11a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11Z"/>',transport:'<path d="m5 8 2-4h10l2 4M4 15v5M20 15v5"/><rect x="3" y="8" width="18" height="9" rx="2"/><path d="M6 12h2M16 12h2"/>',tech:'<rect x="4" y="3" width="16" height="13" rx="2"/><path d="M2 20h20M8 16v4M16 16v4"/>',cloud:'<path d="M6 18a4 4 0 0 1 0-8 6 6 0 0 1 12-1 4.5 4.5 0 0 1 0 9Z"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',cart:'<path d="M3 3h2l3 12h11l3-9H6M10 20h.01M18 20h.01"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',receipt:'<path d="M5 3h14v18l-3-2-4 2-4-2-3 2ZM9 8h6M9 12h6"/>',refresh:'<path d="M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5M4 16a8 8 0 0 0 14 3l3-3m0 5v-5h-5"/>'};
  function icon(name) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.grid}</svg>`;
  }
  function categoryVisual(category) {
    const presets = {
      health: ['health', '#f5edf1', '#956c7e'], home: ['home', '#eef0fa', '#6b73a4'],
      transport: ['transport', '#f7f0e5', '#a17b3b'], credit: ['credit', '#edf2fd', '#587cc2'],
      tech: ['tech', '#ebf3f1', '#558479'], food: ['cart', '#eef1f6', '#596b83'],
      shopping: ['grid', '#eef1f6', '#596b83'], other: ['grid', '#eef1f6', '#596b83']
    };
    const preset = presets[category.id];
    return preset ? { markup: icon(preset[0]), soft: preset[1], color: preset[2] }
      : { markup: escapeHtml(category.emoji), soft: category.soft, color: category.color };
  }
  const budgetPeriods = ['early', 'late'];
  const budgetField = (period, name) => $(name + (period === 'early' ? '' : 'Late'));
  function openBudgetDialog() {
    budgetDraft = { generation: accountGeneration, month: selectedMonth,
      amounts: Object.fromEntries(budgetPeriods.map(period => [period, budgetForPeriod(selectedMonth, period)])),
      defaults: { ...state.settings.defaultPeriodBudgets } };
    $('budgetSaveError').textContent = '';
    $('budgetDialogPeriod').textContent = monthLabel(selectedMonth);
    for (const period of budgetPeriods) {
      const input = budgetField(period, 'budgetInput');
      const date = payPeriodKey(selectedMonth, period);
      const end = period === 'early' ? selectedMonth + '-21' : addMonths(selectedMonth, 1) + '-06';
      budgetField(period, 'budgetLabel').textContent = formatDate(date) + ' – ' + formatDate(end);
      budgetField(period, 'budgetGroup').classList.toggle('current', period === selectedPeriod);
      input.value = String(budgetForPeriod(selectedMonth, period)).replace('.', ',');
      input.dataset.original = input.value;
      input.removeAttribute('aria-invalid');
      budgetField(period, 'budgetError').textContent = '';
      budgetField(period, 'defaultBudgetToggle').checked = false;
    }
    renderBudgetPreview();
    showSheet($('budgetDialog'));
    $('budgetDialogTitle').focus({ preventScroll: true });
  }

  function makeId(prefix = 'id') {
    if (window.crypto?.randomUUID) return `${prefix}_${crypto.randomUUID()}`;
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function createInitialState() {
    return {
      meta: {
        version: 1,
        updatedAt: new Date(0).toISOString()
      },
      settings: {
        defaultBudget: 0,
        budgets: {},
        periodBudgets: {},
        defaultPeriodBudgets: { early: 0, late: 0 },
        categories: defaultCategories.map(item => ({ ...item }))
      },
      savings: { total: 0, categories: [] },
      repayment: window.PulseRepayment.normalize(),
      mandatoryPayments: [],
      loans: [],
      expenses: [],
      unplannedExpenses: []
    };
  }

  function normalizeState(candidate) {
    const fresh = createInitialState();
    if (!candidate || typeof candidate !== 'object') return fresh;
    const settings = candidate.settings && typeof candidate.settings === 'object' ? candidate.settings : {};
    const rawCategories = Array.isArray(settings.categories) ? settings.categories.filter(item => item && typeof item === 'object' && !Array.isArray(item)) : [];
    const categories = rawCategories.length
      ? rawCategories.map((item, index) => ({
          id: String(item.id || makeId('cat')),
          name: String(item.name || `Категория ${index + 1}`).slice(0, 28),
          emoji: String(item.emoji || '•').slice(0, 32),
          color: item.color || PALETTE[index % PALETTE.length],
          soft: item.soft || SOFT_PALETTE[index % SOFT_PALETTE.length],
          enabled: item.enabled !== false
        }))
      : fresh.settings.categories;
    // Independent changes on two devices may leave every category hidden.
    // Keep existing categories and records, but ensure the expense form can be used.
    if (!categories.some(category => category.enabled)) categories[0].enabled = true;

    const fallbackRecordTime = typeof candidate.meta?.updatedAt === 'string' ? candidate.meta.updatedAt : fresh.meta.updatedAt;
    const expenses = Array.isArray(candidate.expenses)
      ? candidate.expenses
          .filter(item => item && typeof item === 'object')
          .map(item => ({
            id: String(item.id || makeId('expense')),
            title: String(item.title || 'Трата').slice(0, 60),
            categoryId: categories.some(category => category.id === item.categoryId) ? item.categoryId : categories[0].id,
            sectionId: expenseSectionId(item, categories),
            amount: Math.max(0, Number(item.amount) || 0),
            date: isDateKey(item.date) ? item.date : toDateKey(now),
            status: item.status === 'paid' ? 'paid' : 'planned',
            completed: item.completed === true || (item.completed == null && item.status === 'paid'),
            ...(Array.isArray(item.payments) ? { payments: item.payments } : {}),
            cancelled: item.cancelled === true,
            ...(typeof item.mandatoryPaymentId === 'string' ? { mandatoryPaymentId: item.mandatoryPaymentId } : {}),
            createdAt: item.createdAt || fallbackRecordTime,
            updatedAt: item.updatedAt || fallbackRecordTime
          }))
      : [];

    expenses.forEach(expense => { expense.payments = normalizeExpensePayments(expense); refreshExpenseStatus(expense); });

    const mandatoryPayments = Array.isArray(candidate.mandatoryPayments)
      ? candidate.mandatoryPayments
          .filter(item => item && typeof item === 'object')
          .map(item => ({
            id: String(item.id || makeId('payment')),
            title: String(item.title || 'Платёж').slice(0, 60),
            amount: Math.max(0, Math.round((Number(item.amount) || 0) * 100) / 100),
            day: Math.min(31, Math.max(1, Math.trunc(Number(item.day) || 1))),
            createdAt: item.createdAt || fallbackRecordTime,
            updatedAt: item.updatedAt || fallbackRecordTime
          }))
          .filter(item => item.amount > 0)
      : [];

    return {
      meta: {
        version: 1,
        updatedAt: candidate.meta?.updatedAt || new Date().toISOString()
      },
      settings: {
        defaultBudget: Math.max(0, Number(settings.defaultBudget ?? fresh.settings.defaultBudget) || 0),
        budgets: settings.budgets && typeof settings.budgets === 'object' ? { ...settings.budgets } : {},
        periodBudgets: Object.fromEntries(Object.entries(settings.periodBudgets || {})
          .filter(([key, value]) => /^\d{4}-\d{2}-(07|22)$/.test(key) && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1e15)
          .map(([key, value]) => [key, Number(value)])),
        defaultPeriodBudgets: {
          early: Number.isFinite(Number(settings.defaultPeriodBudgets?.early)) && Number(settings.defaultPeriodBudgets.early) >= 0
            ? Math.min(1e15, Number(settings.defaultPeriodBudgets.early)) : 0,
          late: Number.isFinite(Number(settings.defaultPeriodBudgets?.late)) && Number(settings.defaultPeriodBudgets.late) >= 0
            ? Math.min(1e15, Number(settings.defaultPeriodBudgets.late)) : 0
        },
        categories
      },
      savings: normalizeSavings(candidate.savings),
      repayment: window.PulseRepayment.normalize(candidate.repayment),
      expenses,
      unplannedExpenses: window.PulseLegacyData.normalize(Array.isArray(candidate.unplannedExpenses)
        ? candidate.unplannedExpenses.map(item => item && typeof item === 'object'
          ? { ...item, createdAt: item.createdAt || fallbackRecordTime, updatedAt: item.updatedAt || fallbackRecordTime }
          : item) : [], categories, toDateKey(now)),
      mandatoryPayments,
      loans: window.PulseLoans.normalize(candidate.loans)
    };
  }

  // Keep historical savings compatible with old backups and synced devices.
  function normalizeSavings(value) {
    const amount = number => Number.isFinite(Number(number)) && Number(number) >= 0 && Number(number) <= 1e12
      ? Math.round(Number(number) * 100) / 100 : 0;
    const seen = new Set();
    return {
      total: amount(value?.total),
      categories: (Array.isArray(value?.categories) ? value.categories : []).filter(item => {
        if (!item || typeof item.id !== 'string' || seen.has(item.id)) return false;
        seen.add(item.id); return true;
      }).map(item => ({ id: item.id, name: String(item.name || 'Категория').slice(0, 60),
        amount: amount(item.amount), deleted: item.deleted === true,
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date(0).toISOString() }))
    };
  }
  function parseMoney(value, max = 1e12) {
    const text = String(value).trim().replace(/\s/g, '').replace(',', '.');
    if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    const decimal = fraction.replace(/0+$/, '');
    const canonical = whole.replace(/^0+(?=\d)/, '') + (decimal ? '.' + decimal : '');
    const amount = Number(canonical);
    return amount <= max && String(amount) === canonical ? amount : null;
  }
  function moneyCents(value) {
    return Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value) * 100)) : 0;
  }
  function expensePayments(expense) {
    if (Array.isArray(expense.payments)) return expense.payments;
    return expense.status === 'paid' && moneyCents(expense.amount) > 0
      ? [{ id: `legacy_${expense.id}`, amount: moneyCents(expense.amount) / 100, date: expense.date,
          createdAt: expense.createdAt, updatedAt: expense.updatedAt, voided: false }] : [];
  }
  function paidAmount(expense) {
    return expensePayments(expense).filter(item => !item.voided).reduce((sum, item) => sum + moneyCents(item.amount), 0) / 100;
  }
  function remainingAmount(expense) {
    return Math.max(0, moneyCents(expense.amount) - moneyCents(paidAmount(expense))) / 100;
  }
  function refreshExpenseStatus(expense) {
    expense.status = remainingAmount(expense) === 0 && moneyCents(expense.amount) > 0 ? 'paid' : 'planned';
  }
  function normalizeExpensePayments(expense) {
    const seen = new Set();
    return expensePayments(expense).filter(item => item && typeof item.id === 'string' && !seen.has(item.id) && seen.add(item.id)
      && Number.isFinite(Number(item.amount)) && moneyCents(item.amount) > 0 && Number(item.amount) <= 1e12)
      .map(item => ({ id: item.id, amount: moneyCents(item.amount) / 100,
        date: isDateKey(item.date) ? item.date : expense.date, voided: item.voided === true,
        createdAt: item.createdAt || expense.createdAt, updatedAt: item.updatedAt || expense.updatedAt }));
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? normalizeState(JSON.parse(raw)) : createInitialState();
    } catch (error) {
      console.warn('Не удалось прочитать локальные данные', error);
      return createInitialState();
    }
  }

  function persistState({ push = true, next = state, render = true } = {}) {
    const snapshot = { ...next, meta: { ...next.meta, updatedAt: new Date().toISOString() } };
    if (!saveLocalState(snapshot)) return false;
    state = snapshot;
    localRevision += 1;
    if (render) renderAll();
    if (push && !suppressCloudPush) scheduleCloudPush();
    return true;
  }

  function saveLocalState(snapshot = state) {
    try {
      localStorage.setItem(activeCloudAccountId ? STORAGE_KEY + '-account-' + activeCloudAccountId : STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      showToast('Не удалось сохранить данные на устройстве. Экспортируй резервную копию.');
      return false;
    }
    if (activeCloudAccountId) {
      try { localStorage.removeItem?.(STORAGE_KEY); } catch {}
    }
    return true;
  }

  function activateCloudAccount(userId) {
    if (!userId || activeCloudAccountId === userId) return;
    try {
      const owner = localStorage.getItem(STORAGE_KEY + '-owner');
      const saved = localStorage.getItem(STORAGE_KEY + '-account-' + userId);
      // The first login adopts existing legacy local data once; other logins
      // load only their own copy, or start with a clean cloud-bound profile.
      const next = saved ? normalizeState(JSON.parse(saved)) : owner ? createInitialState() : state;
      accountGeneration += 1;
      activeCloudAccountId = userId;
      state = next;
      localRevision += 1;
      if (!saveLocalState()) throw new Error('Local account storage unavailable');
      localStorage.setItem(STORAGE_KEY + '-owner', userId);
      renderAll();
    } catch (error) {
      setSyncState('error', 'Не удалось открыть данные аккаунта');
      showCloudMessage('Не удалось загрузить данные аккаунта с устройства. Освободи место и попробуй ещё раз.', true);
      throw error;
    }
  }

  function deactivateCloudAccount() {
    if (!activeCloudAccountId) return;
    accountGeneration += 1;
    activeCloudAccountId = null;
    state = createInitialState();
    localRevision += 1;
    try { localStorage.removeItem?.(STORAGE_KEY); } catch {}
    renderAll();
  }

  function toMonthKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function toDateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function isDateKey(value) {
    return window.PulseLoans.validDate(value);
  }

  function monthLabel(monthKey) {
    const [year, month] = monthKey.split('-').map(Number);
    const label = MONTHS[month - 1] || '';
    return `${label.charAt(0).toUpperCase()}${label.slice(1)} ${year}`;
  }

  function formatMoney(value, compact = false) {
    const amount = Number(value) || 0;
    if (compact && Math.abs(amount) >= 1000000) {
      return `${COMPACT_MONEY_FORMAT.format(amount / 1000000)} млн ₽`;
    }
    return `${(Number.isInteger(amount) ? MONEY_FORMAT : CENTS_FORMAT).format(amount)} ₽`;
  }

  function setMoneyLabel(id, amount) {
    const node = $(id);
    const value = formatMoney(amount);
    node.textContent = value;
    node.classList.toggle('wide-money', value.length > 11);
    node.classList.toggle('very-wide-money', value.length > 15);
  }

  function formatDate(dateKey) {
    const date = new Date(`${dateKey}T12:00:00`);
    return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}`;
  }

  function expenseWord(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return 'трата';
    if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return 'траты';
    return 'трат';
  }

  function budgetForMonth(monthKey = selectedMonth) {
    const direct = Number(state.settings.budgets?.[monthKey]);
    return Number.isFinite(direct) && direct >= 0 ? direct : Number(state.settings.defaultBudget) || 0;
  }

  function payPeriodKey(monthKey = selectedMonth, period = selectedPeriod) {
    return monthKey + (period === 'early' ? '-07' : '-22');
  }
  function budgetForPeriod(monthKey = selectedMonth, period = selectedPeriod) {
    const direct = state.settings.periodBudgets?.[payPeriodKey(monthKey, period)];
    return direct !== undefined ? direct : Number(state.settings.defaultPeriodBudgets?.[period]) || 0;
  }
  function periodForDate(dateKey) {
    const day = Number(dateKey.slice(8, 10));
    const monthKey = dateKey.slice(0, 7);
    return day <= 6
      ? { month: addMonths(monthKey, -1), period: 'late' }
      : { month: monthKey, period: day <= 21 ? 'early' : 'late' };
  }
  function expensesForPeriod(monthKey = selectedMonth, period = selectedPeriod) {
    const start = payPeriodKey(monthKey, period);
    const end = period === 'early' ? monthKey + '-22' : addMonths(monthKey, 1) + '-07';
    return state.expenses.filter(expense => !expense.cancelled && expense.date >= start && expense.date < end)
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt)));
  }
  function expensesForMonth(monthKey = selectedMonth) {
    return state.expenses
      .filter(expense => !expense.cancelled && expense.date.startsWith(monthKey))
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt)));
  }

  function setExpensePeriod(period) {
    if (period !== 'early' && period !== 'late') return;
    selectedPeriod = period;
    renderOverview();
  }

  function categoryById(id) {
    return state.settings.categories.find(item => item.id === id) || state.settings.categories[0] || defaultCategories[7];
  }

  function addMonths(monthKey, delta) {
    const [year, month] = monthKey.split('-').map(Number);
    return toMonthKey(new Date(year, month - 1 + delta, 1));
  }

  function setSelectedMonth(monthKey) {
    selectedMonth = monthKey;
    overviewDay = null;
    renderAll();
  }

  function goCurrentMonth() {
    const today = new Date();
    lastDay = toDateKey(today);
    const target = periodForDate(toDateKey(today));
    selectedPeriod = target.period;
    setSelectedMonth(target.month);
  }

  function refreshDay() {
    if (document.hidden || document.querySelector('dialog[open]')) return;
    if (lastDay !== toDateKey(new Date())) goCurrentMonth();
  }

  function navigate(screenName) {
    if (!['overview', 'settings'].includes(screenName)) return;
    screenScroll.set(activeScreen, window.scrollY);
    activeScreen = screenName;
    qsa('.screen').forEach(screen => screen.classList.toggle('active', screen.dataset.screen === screenName));
    const profile = $('profileButton');
    if (screenName === 'settings') profile.setAttribute('aria-current', 'page');
    else profile.removeAttribute('aria-current');
    $('appMain')?.focus({ preventScroll: true });
    window.scrollTo({ top: screenScroll.get(screenName) || 0, behavior: 'instant' });
    qsa('#pulseNavigation [data-nav]').forEach(button => {
      if (button.dataset.nav === screenName) button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    });
    if (screenName === 'settings') renderSettings();
  }

  function renderAll() {
    const label = monthLabel(selectedMonth);
    ['overviewMonthLabel'].forEach(id => {
      $(id).textContent = label;
      $(id).setAttribute('aria-label', `${label}. Перейти к ближайшей дате`);
    });
    renderOverview();
    renderSettings(); renderCategoryPicker(); if (historyExpanded) renderHistory(); updateCloudUi();
  }

  function renderOverview() {
    const periodExpenses = expensesForPeriod();
    const plannedTotal = periodExpenses.reduce((sum, expense) => sum + moneyCents(expense.amount), 0);
    const budget = budgetForPeriod();
    const available = (moneyCents(budget) - plannedTotal) / 100;
    const value = formatMoney(available);
    const amountNode = $('availableAmount');
    const changed = amountNode.textContent && amountNode.textContent !== value;
    amountNode.textContent = value;
    if (changed && amountNode.animate && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      amountNode.animate([{opacity:.55,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],{duration:280,easing:'cubic-bezier(.2,.8,.2,1)'});
    }
    $('availableAmount').className = value.length > 13 ? 'huge' : value.length > 9 ? 'long' : '';
    $('availableAmount').style.color = available < 0 ? 'var(--hero-negative)' : '';
    setMoneyLabel('budgetAmount', budget);
    $('budgetAmount').hidden = false;
    $('plannedTotalAmount').hidden = !periodExpenses.length;
    setMoneyLabel('plannedTotalValue', plannedTotal / 100);
    renderOverviewSummary(periodExpenses, budget, available);
    renderPlanCount(periodExpenses);
    $('budgetActionLabel').textContent = budget === 0 ? 'Задать бюджет' : 'Бюджет';
    const monthName = MONTHS_GENITIVE[Number(selectedMonth.slice(5, 7)) - 1];
    $('expensePeriodTabs').querySelectorAll('[data-period]').forEach(tab => {
      const period = tab.dataset.period;
      const active = period === selectedPeriod;
      tab.querySelector('.period-date').textContent = (period === 'early' ? 7 : 22) + ' ' + monthName;
      const periodPlanned = expensesForPeriod(selectedMonth, period)
        .reduce((sum, expense) => sum + moneyCents(expense.amount), 0);
      tab.querySelector('.period-total').textContent = formatMoney(
        (moneyCents(budgetForPeriod(selectedMonth, period)) - periodPlanned) / 100);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    $('upcomingList').setAttribute('aria-labelledby', selectedPeriod === 'early' ? 'expensePeriodEarly' : 'expensePeriodLate');
    renderExpenseList($('upcomingList'), periodExpenses);
    const alert = $('budgetAlert');
    alert.classList.toggle('hidden', available >= 0);
    alert.textContent = available < 0 ? `Траты превышают бюджет на ${formatMoney(-available)}` : '';
    renderTrend();
    renderRecent();
    renderCategoryBreakdown(periodExpenses);
    renderSavingsBreakdown();
  }

  // 3.0 presentation: computed from the existing cloud-compatible state.
  function periodTotal(expenses) {
    return expenses.reduce((sum, item) => sum + moneyCents(item.amount), 0) / 100;
  }
  function periodEnd(month, period) {
    return period === 'early' ? month + '-22' : addMonths(month, 1) + '-07';
  }
  function daysBetween(from, to) {
    return Math.max(0, Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000));
  }
  function periodRange(month, period) {
    const start = payPeriodKey(month, period);
    const end = periodEnd(month, period);
    const last = new Date(Date.parse(end + 'T12:00:00Z') - 86400000);
    return formatDate(start) + ' — ' + formatDate(last.toISOString().slice(0, 10));
  }
  function renderOverviewSummary(expenses, budget, available) {
    const start = payPeriodKey(), end = periodEnd(selectedMonth, selectedPeriod);
    const today = toDateKey(new Date());
    const current = start <= today && today < end;
    const days = daysBetween(current ? today : start, end);
    const done = periodTotal(expenses.filter(item => item.completed));
    const total = periodTotal(expenses);
    const pending = Math.max(0, Math.round((total - done) * 100) / 100);
    const free = Math.max(0, available);
    const denominator = Math.max(total + free, 1);
    $('availableLabel').textContent = 'Свободно до ' + formatDate(end);
    $('selectedPeriodRange').textContent = periodRange(selectedMonth, selectedPeriod);
    $('periodDays').textContent = current ? days + ' дн.' : today < start ? 'Будущий период' : 'Закрытый период';
    $('dailyAllowance').textContent = current && days > 0 ? 'Около ' + formatMoney(Math.floor(Math.max(0, available) / days)) + ' в день' : '';
    const scale = $('allocation');
    [done, pending, free].forEach((amount, index) => {
      scale.children[index].style.flex = String(Math.max(0, amount / denominator));
      scale.children[index].style.display = amount ? '' : 'none';
    });
    scale.classList.toggle('empty-scale', !total && !free);
    setMoneyLabel('allocationDone', done);
    setMoneyLabel('allocationPending', pending);
    setMoneyLabel('allocationFree', available);
    $('allocation').nextElementSibling.classList.toggle('wide-allocation', [done, pending, available].some(value => formatMoney(value).length > 11));
    setMoneyLabel('mandatoryTotal', periodTotal(expenses.filter(item => ['credit','home'].includes(expenseSectionId(item)))));
    setMoneyLabel('savingsTotal', state.savings.total);
  }
  function recentPeriodBuckets(today = toDateKey(new Date())) {
    const active = periodForDate(today);
    const month = active.month;
    return [-2, -1, 0].flatMap(offset => {
      const key = addMonths(month, offset);
      return budgetPeriods.map(period => {
        const date = payPeriodKey(key, period);
        const expenses = expensesForPeriod(key, period);
        return {key, period, date, total: periodTotal(expenses),
          done: periodTotal(expenses.filter(item => item.completed)),
          current: key === active.month && period === active.period,
          future: date > today };
      });
    });
  }
  function renderTrend() {
    const chart = $('trendChart');
    const activeKey = payPeriodKey();
    const buckets = recentPeriodBuckets();
    const maximum = Math.max(1,...buckets.map(b => b.total));
    const inChart = buckets.find(b => b.date === activeKey);
    const selectedExpenses = inChart ? null : expensesForPeriod(selectedMonth, selectedPeriod);
    const selected = inChart || { key: selectedMonth, period: selectedPeriod, date: activeKey,
      current: false, future: activeKey > toDateKey(new Date()), total: periodTotal(selectedExpenses),
      done: periodTotal(selectedExpenses.filter(item => item.completed)) };
    const monthNames = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
    const focused = document.activeElement?.dataset?.trendDate;
    chart.innerHTML = [0,2,4].map(index => {
      const items = buckets.slice(index,index+2);
      return '<div class="trend-group"><div class="trend-pair">'+items.map(item => {
        const value = Math.max(3, item.total / maximum * 100);
        const label = formatDate(item.date) + ': ' + formatMoney(item.total) + (item.current ? ', текущий' : item.future ? ', будущий' : '');
        return '<button type="button" class="trend-bar' + (item.current?' current':'') + (item.future?' future':'') + '" data-trend-date="'+item.date+'" aria-label="'+escapeAttr(label)+'" aria-pressed="'+(item.date===selected.date)+'"><span class="trend-bar-track"><span class="trend-fill" style="--height:'+value.toFixed(2)+'%"></span></span><span class="trend-day">'+(item.period==='early'?'7':'22')+'</span></button>';
      }).join('')+'</div><span class="trend-month">'+monthNames[Number(items[0].key.slice(5,7))-1]+'</span></div>';
    }).join('');
    $('trendDetail').innerHTML = '<div><strong>'+escapeHtml(periodRange(selected.key,selected.period))+'</strong><span>'+ (inChart ? (selected.current?'Текущий период':selected.future?'Будущий период':'Завершённый период') : 'Вне графика · '+(selected.future?'Будущий период':'Завершённый период'))+'</span></div><div><b>'+escapeHtml(formatMoney(selected.total))+'</b><span>Выполнено '+escapeHtml(formatMoney(selected.done))+'</span></div>';
    if (focused) chart.querySelector('[data-trend-date="'+focused+'"]')?.focus({preventScroll:true});
  }
  function applyTheme(next) {
    theme = next === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'dark' ? '#303137' : '#f1f1f4';
    const scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.content = theme;
    qsa('[data-theme-choice]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.themeChoice===theme)));
    try { localStorage.setItem('pulse-ui-theme',theme); } catch {}
  }
  function historyRows() {
    return state.expenses.filter(item=>!item.cancelled).slice().sort((a,b) =>
      String(b.createdAt).localeCompare(String(a.createdAt)) || b.date.localeCompare(a.date));
  }
  function historyRow(item) {
    const category = categoryById(item.categoryId);
    const visual = categoryVisual(category);
    return '<button class="p3-history-row" type="button" data-history-id="'+escapeAttr(item.id)+'"><span class="p3-history-icon">'+visual.markup+'</span><span class="p3-history-copy"><strong>'+escapeHtml(item.title)+'</strong><small>'+escapeHtml(category.name)+' · '+escapeHtml(formatDate(item.date))+'</small></span><span class="p3-history-value"><b>'+escapeHtml(formatMoney(item.amount))+'</b><small class="'+(item.completed?'completed':'')+'">'+(item.completed?'Выполнено':'В плане')+'</small></span></button>';
  }
  function renderRecent() {
    const list = historyRows().slice(0,10);
    $('recentOperations').innerHTML = list.length ? list.map(historyRow).join('') : '<p class="p3-empty">Пока нет записей. Добавь первую трату.</p>';
  }
  function renderHistory() {
    const query = $('historyQuery').value.trim().toLocaleLowerCase('ru-RU');
    const list = historyRows().filter(item =>
      (historyFilter==='all'||(historyFilter==='done' ? item.completed : !item.completed)) &&
      (!query || [item.title,categoryById(item.categoryId).name, formatMoney(item.amount),
        item.date, item.date.split('-').reverse().join('.'), formatDate(item.date)].some(value=>String(value).toLocaleLowerCase('ru-RU').includes(query))
        || (/^[\d\s.,₽]+$/.test(query) && String(item.amount).includes(query.replace(/[\s₽]/g,'').replace(',','.')))));
    $('historySummary').textContent = list.length+' '+expenseWord(list.length)+' · '+formatMoney(periodTotal(list));
    $('historyList').innerHTML = list.length ? list.slice(0,historyLimit).map(historyRow).join('') : '<p class="p3-empty">Нет подходящих операций</p>';
    $('historyMore').hidden = list.length <= historyLimit;
    qsa('[data-history-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.historyFilter===historyFilter)));
  }
  function renderCategoryBreakdown(expenses) {
    const total = periodTotal(expenses);
    const sums = new Map();
    for (const item of expenses) sums.set(item.categoryId,(sums.get(item.categoryId)||0)+moneyCents(item.amount));
    const items = [...sums].sort((a,b)=>b[1]-a[1]);
    const colors = ['#a9b5d3','#ffa36d','#8199c4','#b6a3c4','#d2ba84','#a5a8b5'];
    $('categoryBreakdown').innerHTML = items.length ? items.map(([id,cents],index) => {
      const percent = total ? cents / (total * 100) * 100 : 0;
      return '<div class="p3-category"><div><span>'+escapeHtml(categoryById(id).name)+'</span><b>'+escapeHtml(formatMoney(cents/100))+'</b></div><div class="category-progress"><i style="width:'+Math.min(100,percent).toFixed(1)+'%;background:'+colors[index % colors.length]+'"></i></div></div>';
    }).join('') : '<p class="p3-empty">В этом периоде пока нет трат</p>';
  }
  function renderSavingsBreakdown() {
    const categories = state.savings.categories.filter(item=>!item.deleted);
    $('savingsDetails').hidden = !categories.length;
    $('savingsBreakdown').innerHTML = categories.map(item=>'<div class="p3-savings-row"><span>'+escapeHtml(item.name)+'</span><b>'+escapeHtml(formatMoney(item.amount))+'</b></div>').join('');
  }

  function toggleHistory() {
    historyExpanded = !historyExpanded;
    $('toggleHistory').setAttribute('aria-expanded', String(historyExpanded));
    $('toggleHistory').textContent = historyExpanded ? 'Свернуть' : 'Все';
    $('inlineHistory').hidden = !historyExpanded;
    $('recentOperations').hidden = historyExpanded;
    if (historyExpanded) renderHistory();
  }

  function renderPlanCount(periodExpenses) {
    const doneCount = periodExpenses.filter(item => item.completed).length;
    $('planCount').textContent = periodExpenses.length ? 'Выполнено ' + doneCount + ' из ' + periodExpenses.length : '';
    $('planCount').setAttribute('aria-label', 'Выполнено ' + doneCount + ' из ' + periodExpenses.length);
  }

  function renderExpenseList(container, expenses) {
    const collapsed = new Set(Array.from(container.querySelectorAll('details:not([open])'), el => el.dataset.expenseSection));
    const focused = document.activeElement;
    const focusedExpense = container.contains(focused) ? focused?.dataset.toggleCompleted : undefined;
    container.innerHTML = EXPENSE_SECTIONS.map(section => {
      const entries = expenses.filter(expense => expenseSectionId(expense) === section.id);
      const total = entries.reduce((sum, expense) => sum + moneyCents(expense.amount), 0) / 100;
      const rows = entries.map(expense => {
        const done = expense.completed === true;
        return `<div class="row expense-row${done ? ' done' : ''}">
          <button class="tick" type="button" data-toggle-completed="${escapeAttr(expense.id)}" aria-pressed="${done}" aria-label="${done ? 'Вернуть в план' : 'Отметить выполненной'}: ${escapeAttr(expense.title)}"><i><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></i></button>
          <button class="edit" type="button" data-expense-id="${escapeAttr(expense.id)}"><span><span class="name">${escapeHtml(expense.title)}</span><small>${escapeHtml(formatDate(expense.date))}</small></span><b>${escapeHtml(formatMoney(expense.amount))}</b></button>
        </div>`;
      }).join('');
      if (section.add) {
        const open = $('section-title-' + section.id)?.getAttribute('aria-expanded') !== 'false';
        return `<div class="pinned-head ${section.id}-head" data-expense-section="${section.id}">
          <button type="button" data-section-toggle="${section.id}" id="section-title-${section.id}" aria-expanded="${open}" aria-controls="expenses-${section.id}">
            <span>${section.name}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></span>
            <b>${escapeHtml(formatMoney(total))}</b>
          </button>
          <button type="button" class="quick-add" id="${section.add}" aria-label="${section.action}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
        </div>
        <div id="expenses-${section.id}" ${open ? '' : 'hidden'}>${rows || '<p class="empty">Пока нет платежей</p>'}</div>`;
      }
      if (!expenses.length) return '';
      return `<details data-expense-section="${section.id}" ${collapsed.has(section.id) ? '' : 'open'}>
        <summary data-section-toggle="${section.id}" id="section-title-${section.id}"><span>${section.name}<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></span><b>${escapeHtml(formatMoney(total))}</b></summary>
        <div id="expenses-${section.id}">${rows || '<p class="empty">Пока нет трат</p>'}</div>
      </details>`;
    }).join('');
    for (const section of EXPENSE_SECTIONS) {
      if (!section.add) continue;
      $('section-title-' + section.id).addEventListener('click', event => {
        const payments = $('expenses-' + section.id);
        payments.hidden = !payments.hidden;
        event.currentTarget.setAttribute('aria-expanded', String(!payments.hidden));
      });
      $(section.add).addEventListener('click', () => openExpenseDialog(null, section.id));
    }
    container.querySelectorAll('[data-toggle-completed]').forEach(button =>
      button.addEventListener('click', () => toggleExpenseCompletion(button)));
    container.querySelectorAll('[data-expense-id]').forEach(button => button.addEventListener('click', () => openExpenseDialog(button.dataset.expenseId)));
    if (focusedExpense) {
      Array.from(container.querySelectorAll('[data-toggle-completed]'))
        .find(button => button.dataset.toggleCompleted === focusedExpense)?.focus({ preventScroll: true });
    }
  }

  function toggleExpenseCompletion(button) {
    const expense = state.expenses.find(item => item.id === button.dataset.toggleCompleted && !item.cancelled);
    if (!expense) return;
    const previousCompleted = expense.completed;
    const previousUpdatedAt = expense.updatedAt;
    expense.completed = !expense.completed;
    expense.updatedAt = new Date().toISOString();
    if (!persistState({ render: false })) {
      expense.completed = previousCompleted;
      expense.updatedAt = previousUpdatedAt;
      return;
    }
    const periodExpenses = expensesForPeriod();
    renderPlanCount(periodExpenses);
    const budget = budgetForPeriod();
    renderOverviewSummary(periodExpenses, budget, budget - periodTotal(periodExpenses));
    renderTrend(); renderRecent(); renderHistory(); renderSavingsBreakdown();
    button.closest('.expense-row').classList.toggle('done', expense.completed);
    button.setAttribute('aria-pressed', String(expense.completed));
    button.setAttribute('aria-label', (expense.completed ? 'Вернуть в план: ' : 'Отметить выполненной: ') + expense.title);
  }

  function renderBudgetPreview() {
    for (const period of budgetPeriods) {
      const planned = expensesForPeriod(budgetDraft?.month || selectedMonth, period).reduce((sum, expense) => sum + moneyCents(expense.amount), 0);
      const budget = parseMoney(budgetField(period, 'budgetInput').value, 1e15);
      budgetField(period, 'budgetPlannedAmount').textContent = formatMoney(planned / 100);
      const remaining = budgetField(period, 'budgetRemainingAmount');
      remaining.textContent = budget === null ? '—' : formatMoney((moneyCents(budget) - planned) / 100);
      remaining.classList.toggle('negative', budget !== null && moneyCents(budget) < planned);
    }
  }

  function renderSettings() {
    $('settingsBudgetLabel').textContent = budgetPeriods.map(period =>
      formatDate(payPeriodKey(selectedMonth, period)) + ' · ' + formatMoney(budgetForPeriod(selectedMonth, period))
    ).join('  /  ');
    if ($('budgetDialog').open) renderBudgetPreview();
    renderCategoryManagement();
  }

  function renderCategoryManagement() {
    const container = $('categoryManageList');
    const focusedCategory = container.contains(document.activeElement) ? document.activeElement?.dataset?.toggleCategory : null;
    container.innerHTML = state.settings.categories.map(category => `
      <div class="category-manage-row">
        <span class="mini-icon" style="background:${escapeAttr(category.soft)};color:${escapeAttr(category.color)}">${escapeHtml(category.emoji)}</span>
        <strong>${escapeHtml(category.name)}</strong>
        <button class="mini-switch ${category.enabled !== false ? 'on' : ''}" type="button" data-toggle-category="${escapeAttr(category.id)}" aria-label="${category.enabled !== false ? 'Скрыть' : 'Показать'} категорию ${escapeAttr(category.name)}" aria-pressed="${category.enabled !== false}"></button>
      </div>`).join('');

    container.querySelectorAll('[data-toggle-category]').forEach(button => {
      button.addEventListener('click', () => {
        const category = state.settings.categories.find(item => item.id === button.dataset.toggleCategory);
        if (!category) return;
        const enabledCount = state.settings.categories.filter(item => item.enabled !== false).length;
        if (category.enabled !== false && enabledCount <= 1) {
          $('categoryManageError').textContent = 'Нужна хотя бы одна активная категория';
          return;
        }
        $('categoryManageError').textContent = '';
        const previous = category.enabled;
        category.enabled = category.enabled === false;
        if (!persistState()) {
          category.enabled = previous;
          $('categoryManageError').textContent = localSaveError;
        }
      });
    });
    if (focusedCategory) Array.from(container.querySelectorAll('[data-toggle-category]')).find(el => el.dataset.toggleCategory === focusedCategory)?.focus({ preventScroll: true });
  }

  function renderCategoryPicker() {
    const editing = Boolean($('expenseId').value);
    const available = state.settings.categories.filter(category => category.enabled !== false || (editing && category.id === selectedCategoryId));
    const unavailable = !available.some(category => category.id === selectedCategoryId);
    const needsChoice = $('expenseDialog').open && unavailable;
    if (unavailable && !needsChoice) selectedCategoryId = available[0]?.id || state.settings.categories[0]?.id;
    const placeholder = needsChoice ? '<option value="" selected disabled>Выбери другую категорию</option>' : '';
    $('categoryPicker').innerHTML = placeholder + available.map(category => `<option value="${escapeAttr(category.id)}" ${category.id === selectedCategoryId ? 'selected' : ''}>${escapeHtml(category.name)}</option>`).join('');
  }

  function selectPaymentCategory(section) {
    const categories = state.settings.categories.filter(item => item.enabled !== false);
    const category = (section === 'home'
      ? categories.find(item => item.id === 'home' || /^квартира$/i.test(item.name.trim()))
      : categories.find(item => item.id === 'credit' || /^кредиты?$/i.test(item.name.trim())))
      || categories.find(item => item.id === 'other');
    if (category) selectedCategoryId = category.id;
  }

  function editableExpenseFingerprint(expense) {
    return JSON.stringify([expense.title, expense.amount, expense.date, expense.sectionId,
      expense.categoryId, expense.cancelled, expense.mandatoryPaymentId, expense.updatedAt]);
  }

  function openExpenseDialog(expenseId = null, sectionId = 'other') {
    const dialog = $('expenseDialog');
    const expense = expenseId ? state.expenses.find(item => item.id === expenseId) : null;
    expenseDraft = { generation: accountGeneration, fingerprint: expense ? editableExpenseFingerprint(expense) : null };
    $('expenseForm').reset();
    delete $('categoryPicker').dataset.chosen;
    $('expenseId').value = expense?.id || '';
    $('expenseError').textContent = '';
    $('expenseAmountError').textContent = '';
    $('expenseAmount').removeAttribute('aria-invalid');
    $('expenseDialogTitle').textContent = expense ? 'Редактировать трату' : 'Новая трата';
    $('saveExpenseButton').textContent = expense ? 'Сохранить изменения' : 'Добавить в план';
    $('deleteExpenseButton').classList.toggle('hidden', !expense);
    const targetSection = expense ? expenseSectionId(expense) : sectionId;
    qsa('input[name="expenseSection"]').forEach(input => { input.checked = input.value === targetSection; });

    if (expense) {
      $('expenseTitle').value = expense.title;
      $('expenseAmount').value = expense.amount;
      $('expenseDate').value = expense.date;
      selectedCategoryId = expense.categoryId;
    } else {
      $('expenseDate').value = `${selectedMonth}-${selectedPeriod === 'early' ? '07' : '22'}`;
      const first = state.settings.categories.find(category => category.enabled !== false);
      selectedCategoryId = state.settings.categories.some(category => category.id === selectedCategoryId && category.enabled !== false)
        ? selectedCategoryId : first?.id || state.settings.categories[0]?.id || 'other';
    }
    if (!expense && targetSection !== 'other') selectPaymentCategory(targetSection);
    renderCategoryPicker();
    showSheet(dialog);
    $('expenseDialogTitle').focus({ preventScroll: true });
  }

  function closeExpenseDialog() {
    if ($('expenseDialog').open) closeSheet($('expenseDialog'));
  }

  function saveExpense(event) {
    event.preventDefault();
    $('expenseError').textContent = '';
    if (expenseDraft?.generation !== accountGeneration) { $('expenseError').textContent = changedAccountError; return; }

    const title = $('expenseTitle').value.trim();
    const amount = parseMoney($('expenseAmount').value);
    const date = $('expenseDate').value;
    const sectionId = document.querySelector('input[name="expenseSection"]:checked')?.value;
    if (!title) { $('expenseError').textContent = 'Укажите название траты'; return; }
    if (amount === null || amount <= 0) {
      $('expenseAmountError').textContent = 'Введи сумму больше нуля, до двух знаков после запятой.';
      $('expenseAmount').setAttribute('aria-invalid', 'true');
      $('expenseAmount').focus();
      return;
    }
    if (!isDateKey(date)) { $('expenseError').textContent = 'Выберите дату'; return; }
    if (!EXPENSE_SECTIONS.some(section => section.id === sectionId)) { $('expenseError').textContent = 'Выберите раздел'; return; }
    if (!state.settings.categories.some(category => category.id === selectedCategoryId && (category.enabled !== false || $('expenseId').value))) {
      $('expenseError').textContent = 'Выбери доступную категорию';
      $('categoryPicker').focus();
      return;
    }

    const previousExpenses = state.expenses.map(expense => ({ ...expense }));
    const previousMonth = selectedMonth;
    const previousPeriod = selectedPeriod;
    const previousDay = overviewDay;
    const previousUpdatedAt = state.meta.updatedAt;
    const id = $('expenseId').value;
    const existing = id ? state.expenses.find(item => item.id === id) : null;
    if (id && (!existing || existing.cancelled)) { $('expenseError').textContent = 'Трата удалена в другом сеансе. Закрой форму и обнови список.'; return; }
    if (existing && editableExpenseFingerprint(existing) !== expenseDraft?.fingerprint) { $('expenseError').textContent = 'Трата изменена в другом сеансе. Открой её снова, чтобы не потерять изменения.'; return; }
    if (existing?.mandatoryPaymentId && state.expenses.some(item => item.id !== existing.id && item.mandatoryPaymentId === existing.mandatoryPaymentId && item.date.slice(0, 7) === date.slice(0, 7))) {
      $('expenseError').textContent = 'Этот регулярный платеж уже есть в выбранном месяце.';
      return;
    }
    const timestamp = new Date().toISOString();
    if (existing) {
      Object.assign(existing, { title, amount, date, sectionId, categoryId: selectedCategoryId, updatedAt: timestamp });
    } else {
      state.expenses.push({
        id: makeId('expense'),
        title,
        amount,
        date,
        categoryId: selectedCategoryId,
        sectionId,
        status: 'planned',
        createdAt: timestamp,
        updatedAt: timestamp
      });
    }
    if (sectionId === 'credit' || sectionId === 'home') $('section-title-' + sectionId).setAttribute('aria-expanded', 'true');
    const targetPeriod = periodForDate(date);
    selectedMonth = targetPeriod.month;
    selectedPeriod = targetPeriod.period;
    if (overviewDay && overviewDay !== date) overviewDay = null;
    if (!persistState()) {
      state.expenses = previousExpenses;
      state.meta.updatedAt = previousUpdatedAt;
      selectedMonth = previousMonth;
      selectedPeriod = previousPeriod;
      overviewDay = previousDay;
      $('expenseError').textContent = localSaveError;
      return;
    }
    closeExpenseDialog();
    if (activeScreen !== 'overview') navigate('overview');
    try { if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) navigator.vibrate?.(9); } catch {}
    showToast(existing ? 'Трата обновлена' : 'Трата добавлена');
  }

  function deleteExpense() {
    const id = $('expenseId').value, expense = state.expenses.find(item => item.id === id);
    if (expenseDraft?.generation !== accountGeneration) { $('expenseError').textContent = changedAccountError; return; }
    if (!expense || expense.cancelled) { $('expenseError').textContent = 'Трата уже удалена.'; return; }
    if (editableExpenseFingerprint(expense) !== expenseDraft?.fingerprint) { $('expenseError').textContent = 'Трата изменена в другом сеансе. Открой её снова.'; return; }
    const deletedGeneration = accountGeneration;
    const before = state.expenses;
    const dialog = $('expenseDialog');
    const sectionId = expenseSectionId(expense);
    const section = $('expenses-' + sectionId);
    const editButtons = Array.from(section?.querySelectorAll('[data-expense-id]') || []);
    const index = editButtons.findIndex(button => button.dataset.expenseId === id);
    const neighbor = (editButtons[index + 1] || editButtons[index - 1])?.dataset.expenseId;
    state.expenses = state.expenses.filter(item => item.id !== id);
    if (!persistState()) { state.expenses = before; $('expenseError').textContent = localSaveError; return; }
    dialog.addEventListener('close', () => {
      const replacement = Array.from($('expenses-' + sectionId)?.querySelectorAll('[data-expense-id]') || [])
        .find(button => button.dataset.expenseId === neighbor);
      (historyExpanded ? $('historyQuery') : replacement || $('section-title-' + sectionId) || $('addExpenseButton')).focus({ preventScroll: true });
    }, { once: true });
    closeExpenseDialog();
    showToast('Трата удалена', () => {
      if (accountGeneration !== deletedGeneration || state.expenses.some(item => item.id === id)) return;
      const restored = { ...expense, updatedAt: new Date().toISOString() };
      state.expenses.push(restored);
      if (!persistState()) state.expenses = state.expenses.filter(item => item.id !== id);
    });
  }

  function saveBudget(event) {
    event?.preventDefault();
    $('budgetSaveError').textContent = '';
    if (budgetDraft?.generation !== accountGeneration) { $('budgetSaveError').textContent = changedAccountError; return; }
    const month = budgetDraft.month;
    const previous = state.settings;
    const next = { ...previous, periodBudgets: { ...previous.periodBudgets },
      defaultPeriodBudgets: { ...previous.defaultPeriodBudgets } };
    for (const period of budgetPeriods) {
      const input = budgetField(period, 'budgetInput');
      const amount = parseMoney(input.value, 1e15);
      if (amount === null) {
        budgetField(period, 'budgetError').textContent = 'Введи сумму от нуля, до двух знаков после запятой.';
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      const repeat = budgetField(period, 'defaultBudgetToggle').checked;
      // Leave untouched inherited budgets and concurrent cloud changes alone.
      if (input.value !== input.dataset.original || repeat) {
        if (budgetForPeriod(month, period) !== budgetDraft.amounts[period] ||
            (repeat && previous.defaultPeriodBudgets[period] !== budgetDraft.defaults[period])) {
          $('budgetSaveError').textContent = 'Бюджет изменён в другом сеансе. Открой форму снова, чтобы не потерять изменения.';
          return;
        }
        next.periodBudgets[payPeriodKey(month, period)] = amount;
      }
      if (repeat) next.defaultPeriodBudgets[period] = amount;
    }
    state.settings = next;
    if (!persistState()) { state.settings = previous; $('budgetSaveError').textContent = localSaveError; return; }
    closeSheet($('budgetDialog'));
    showToast('Планируемый бюджет сохранен');
  }

  function updateCategoryEmojiChoices() {
    const current=$('categoryEmoji').value.trim();
    qsa('[data-category-emoji]').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset.categoryEmoji===current));
    });
  }

  function openCategoryDialog() {
    categoryDraftGeneration = accountGeneration;
    $('categoryError').textContent = '';
    $('categoryForm').reset();
    $('categoryEmoji').value='✨';
    updateCategoryEmojiChoices();
    showSheet($('categoryDialog'));
    setTimeout(() => $('categoryName').focus(), 80);
  }

  function saveCategory(event) {
    event.preventDefault();
    $('categoryError').textContent = '';
    if (categoryDraftGeneration !== accountGeneration) { $('categoryError').textContent = changedAccountError; return; }
    const name = $('categoryName').value.trim();
    const rawEmoji = $('categoryEmoji').value.trim();
    if (!name) { $('categoryError').textContent = 'Укажи название категории'; $('categoryName').focus(); return; }
    if (!rawEmoji) { $('categoryError').textContent = 'Выбери эмодзи'; $('categoryEmoji').focus(); return; }
    if (state.settings.categories.some(item=>item.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'))) { $('categoryError').textContent = 'Такая категория уже существует'; $('categoryName').focus(); return; }
    // Store one full grapheme cluster: emojis containing modifiers and ZWJ must not be cut.
    const emoji = typeof Intl.Segmenter==='function'
      ? new Intl.Segmenter('ru',{granularity:'grapheme'}).segment(rawEmoji)[Symbol.iterator]().next().value.segment
      : rawEmoji;
    const index = state.settings.categories.length;
    const category = {
      id: makeId('cat'),
      name: name.slice(0, 28),
      emoji: emoji.slice(0, 32),
      color: PALETTE[index % PALETTE.length],
      soft: SOFT_PALETTE[index % SOFT_PALETTE.length],
      enabled: true
    };
    const previousCategoryId=selectedCategoryId;
    state.settings.categories.push(category);
    selectedCategoryId = category.id;
    if(!persistState()){
      state.settings.categories=state.settings.categories.filter(item=>item.id!==category.id);
      selectedCategoryId=previousCategoryId;
      $('categoryError').textContent = localSaveError;
      return;
    }
    closeSheet($('categoryDialog'));
    showToast('Категория добавлена');
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `pulse-backup-${toDateKey(new Date())}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    showToast('Резервная копия создана');
  }

  function isBackup(value) {
    const isObject = item => item !== null && typeof item === 'object' && !Array.isArray(item);
    const isRecords = items => Array.isArray(items) && items.every(isObject);
    if (!isObject(value) || !isObject(value.settings) || !isRecords(value.expenses)) return false;
    if (value.meta !== undefined && (!isObject(value.meta) || value.meta.version !== 1)) return false;
    const settingsFields = ['categories', 'budgets', 'defaultBudget', 'periodBudgets', 'defaultPeriodBudgets'];
    if (!settingsFields.some(key => Object.hasOwn(value.settings, key))) return false;
    if (value.settings.categories !== undefined && !isRecords(value.settings.categories)) return false;
    if (['budgets', 'periodBudgets', 'defaultPeriodBudgets'].some(key =>
      value.settings[key] !== undefined && !isObject(value.settings[key]))) return false;
    if (value.savings?.categories !== undefined && !isRecords(value.savings.categories)) return false;
    if (value.repayment?.months !== undefined && !isRecords(value.repayment.months)) return false;
    return ['unplannedExpenses', 'mandatoryPayments', 'loans'].every(key => value[key] === undefined || isRecords(value[key]))
      && ['savings', 'repayment'].every(key => value[key] === undefined || isObject(value[key]));
  }

  async function importData(file) {
    if (!file) return;
    const generation = accountGeneration;
    try {
      const imported = JSON.parse(await file.text());
      if (!isBackup(imported)) {
        showToast('Этот файл не похож на резервную копию Пульса.');
        return;
      }
      if (accountGeneration !== generation) {
        showToast('Аккаунт сменился. Выбери резервную копию заново.');
        return;
      }
      const normalized = normalizeState(imported);
      const timestamp = Date.parse(imported.meta?.updatedAt);
      const date = Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp).toLocaleDateString('ru-RU') : '';
      const expenses = normalized.expenses.filter(item => !item.cancelled).length;
      const details = [
        date ? 'Дата данных: ' + date : '',
        'Трат: ' + expenses
      ].filter(Boolean).join('\n');
      if (!window.confirm('Заменить текущие данные резервной копией?\n\n' + details)) return;
      if (persistState({ next: normalized })) showToast('Данные восстановлены');
    } catch (error) {
      console.error(error);
      showToast('Не удалось прочитать резервную копию');
    } finally {
      $('importFile').value = '';
    }
  }

  const closingSheets = new WeakMap();

  function showSheet(dialog) {
    const closing = closingSheets.get(dialog);
    if (closing) { closingSheets.delete(dialog); closing.cancel(); }
    dialog.inert = false;
    if (!dialog.open) dialog.showModal();
  }

  function closeSheet(dialog) {
    if (!dialog?.open || closingSheets.has(dialog)) return;
    if (!dialog.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { dialog.close(); return; }
    const motion = dialog.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(20px)' }], { duration: 160, easing: 'cubic-bezier(.4,0,1,1)' });
    closingSheets.set(dialog, motion);
    dialog.inert = true;
    const finish = () => { if (closingSheets.get(dialog) !== motion) return; closingSheets.delete(dialog); dialog.close(); dialog.inert = false; };
    motion.finished.then(finish, finish);
  }

  // Mobile networks can stall between CORS preflight and the real request for ~30 s.
  // Keep the transport deadline shorter than the operation deadline; never abort a viable request at 12 s.
  const CLOUD_FETCH_TIMEOUT = 65000;
  const CLOUD_OPERATION_TIMEOUT = 75000;
  let authSlowTimer;

  function withCloudTimeout(operation, milliseconds = CLOUD_OPERATION_TIMEOUT) {
    let timer;
    return Promise.race([operation, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('Cloud request timed out'), { code: 'cloud_timeout' })), milliseconds);
    })]).finally(() => clearTimeout(timer));
  }

  async function cloudFetch(input, options = {}) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (options.signal?.aborted) controller.abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, CLOUD_FETCH_TIMEOUT);
    try {
      const response = await window.fetch(input, { ...options, signal: controller.signal });
      // GoTrue 2.45 treats only 502–504 and network failures as retryable.
      // Keep refresh credentials on other transient failures too.
      if (response.status >= 500 || [408, 429].includes(response.status)) {
        const url = new URL(input.url || input, location.href);
        if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
          throw new TypeError('Temporary refresh failure ' + response.status);
        }
      }
      return response;
    }
    catch (error) {
      if (controller.signal.aborted && !options.signal?.aborted) throw Object.assign(new Error('Cloud request timed out'), { code: 'cloud_timeout' });
      throw error;
    } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); }
  }

  function humanizeCloudError(error = {}) {
    const code = String(error.code || ''), message = String(error.message || error || '').toLowerCase();
    if (code === 'cloud_timeout' || message.includes('timed out') || message.includes('timeout')) return 'Сервер не ответил вовремя. Данные сохранены на устройстве. Попробуй подключиться еще раз.';
    if (code === '42501' || message.includes('row-level security') || message.includes('permission denied')) return 'Облако отказало в доступе. Данные сохранены на устройстве. Войди в свой аккаунт повторно.';
    if (code === 'PGRST205' || code === '42P01') return 'Облачное хранилище недоступно. Данные сохранены на устройстве.';
    if (message.includes('quota') || message.includes('storage')) return 'Не удалось сохранить облачную копию на устройстве. Освободи место и повтори.';
    return 'Нет подключения к облачному серверу. Данные сохранены на устройстве. Повтори синхронизацию после восстановления связи.';
  }

  function applyRemoteState(remote) {
    // Persist first: a full device must not replace its in-memory budget with unsaved data.
    localStorage.setItem(activeCloudAccountId ? STORAGE_KEY + '-account-' + activeCloudAccountId : STORAGE_KEY, JSON.stringify(remote));
    if (activeCloudAccountId) localStorage.removeItem?.(STORAGE_KEY);
    suppressCloudPush = true;
    try { state = remote; localRevision += 1; renderAll(); }
    finally { suppressCloudPush = false; }
  }

  function setSyncState(status, text = '') {
    cloudStatus = status;
    const dot = $('syncDot');
    dot.classList.remove('online', 'syncing', 'error');
    if (status) dot.classList.add(status);
    if (text) $('lastSyncText').textContent = text;
    const busy = status === 'syncing';
    $('cloudCard')?.setAttribute?.('aria-busy', String(busy));
    $('syncNowButton').disabled = busy;
    $('syncNowButton').textContent = busy ? 'Синхронизация…' : 'Синхронизировать';
    const operation = $('cloudOperationStatus');
    if (operation) { operation.hidden = !busy; operation.textContent = text || 'Подключаемся к облаку…'; }
    const header = $('headerCloudStatus');
    if (header) {
      header.textContent = busy ? 'Обновляем' : status === 'online' ? 'В облаке' : status === 'error' ? 'Нет связи' : 'Облако';
      $('profileButton').setAttribute('aria-label', 'Облачная синхронизация: ' + header.textContent + '. Открыть настройки');
    }
    if (currentUser) $('cloudSubtitle').textContent = busy ? 'Обновляем облачную копию' : status === 'online' ? 'Данные сохранены в облаке' : status === 'error' ? 'Нет связи с облаком. Данные на устройстве' : 'Аккаунт подключен';
  }

  function cloudAvailable() {
    return SUPABASE_URL.startsWith('https://') && !SUPABASE_URL.includes('__SUPABASE') && SUPABASE_PUBLISHABLE_KEY && !SUPABASE_PUBLISHABLE_KEY.includes('__SUPABASE');
  }

  function cachedUser() {
    try {
      const session = JSON.parse(localStorage.getItem(sessionKey));
      return session?.refresh_token && session.access_token && session.user?.id ? session.user : null;
    } catch { return null; }
  }

  function retryCloud() {
    if (reconnectTimer || document.hidden || !navigator.onLine || recoveryClient) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      initCloud();
    }, retryDelay);
    retryDelay = Math.min(60000, retryDelay * 2);
  }

  function clearRetry() {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    retryDelay = 2000;
  }

  function initCloud() {
    if (recoveryClient || !navigator.onLine) return;
    if (!cloudInitPromise) {
      cloudInitPromise = connectCloud().catch(error => {
        setSyncState('error');
        showCloudMessage(humanizeCloudError(error), true);
        $('retryCloudButton')?.classList.remove('hidden');
        if (cachedUser()) retryCloud();
      }).finally(() => { cloudInitPromise = null; });
    }
    return cloudInitPromise;
  }

  function applySession(user) {
    if (currentUser?.id !== user?.id) unsubscribeRealtime();
    currentUser = user;
    if (user) activateCloudAccount(user.id);
    else {
      clearRetry();
      deactivateCloudAccount();
    }
    updateCloudUi();
  }

  async function connectCloud() {
    if (!cloudAvailable() || !window.supabase?.createClient) throw new Error('Auth library unavailable');
    if (!supabaseClient) {
      supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        global: { fetch: cloudFetch },
        auth: {
          storageKey: sessionKey,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
      // Keep one listener alive even when Android suspends the first request.
      supabaseClient.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') {
          applySession(null);
          return;
        }
        // getSession handles initial state. A failed refresh can also emit null.
        if (event === 'INITIAL_SESSION' || !session?.user) return;
        applySession(session.user);
        if (!cloudInitPromise && !syncInFlight) setTimeout(initCloud, 0);
      });
    }
    const { data, error } = await withCloudTimeout(supabaseClient.auth.getSession());
    if (error) {
      if (!cachedUser()) applySession(null);
      throw error;
    }
    $('retryCloudButton')?.classList.add('hidden');
    applySession(data?.session?.user || null);
    if (!currentUser) return;
    if (!realtimeChannel || cloudStatus === 'error') subscribeRealtime();
    await syncBidirectional();
  }

  function updateCloudUi() {
    if (recoveryClient) return;
    const signedIn = Boolean(currentUser);
    $('signedOutCloud').classList.toggle('hidden', signedIn);
    $('signedInCloud').classList.toggle('hidden', !signedIn);
    if (signedIn) {
      const email = currentUser.email || 'Аккаунт';
      $('accountEmail').textContent = email;
      const initial = email.trim().charAt(0).toUpperCase() || 'В';
      $('accountAvatar').textContent = initial;
      $('profileInitial').textContent = initial;
      $('cloudSubtitle').textContent = 'Синхронизация между устройствами включена';
      setSyncState(syncInFlight ? 'syncing' : cloudStatus);
    } else {
      $('profileInitial').textContent = 'В';
      $('cloudSubtitle').textContent = cloudAvailable() ? 'Войди, чтобы синхронизировать устройства' : 'Облако пока не настроено';
      if (!syncInFlight) setSyncState(cloudAvailable() ? '' : 'error');
    }
  }

  async function requestPasswordReset() {
    if (authBusy) return;
    const field = $('cloudEmail');
    const email = field.value.trim();
    if (!email || !field.checkValidity()) {
      field.focus();
      return showCloudMessage('Для восстановления пароля укажи почту, с которой регистрировался.', true);
    }
    if (!navigator.onLine) return showCloudMessage('Нет интернета. Подключись к сети и повтори попытку.', true);
    if (Date.now() < recoveryAfter) return showCloudMessage('Новое письмо можно запросить через минуту.');
    setCloudBusy(true, 'Запрашиваем ссылку для восстановления…');
    try {
      if (!supabaseClient) await initCloud();
      if (!supabaseClient) throw new Error('Auth network unavailable');
      const { error } = await withCloudTimeout(supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo: location.origin + location.pathname
      }));
      if (error) throw error;
      recoveryAfter = Date.now() + 60000;
      $('cloudPassword').value = '';
      showCloudMessage('Если аккаунт есть, на почту придёт ссылка для смены пароля. Проверь также папку «Спам».');
    } catch (error) {
      showCloudMessage(humanizeAuthError(error), true);
    } finally { setCloudBusy(false); }
  }

  function endRecovery(message, failed = false) {
    recoveryClient = null;
    $('resetForm').reset();
    $('resetForm').classList.add('hidden');
    $('signedOutCloud').classList.remove('hidden');
    showCloudMessage(message, failed);
    updateCloudUi();
    if (navigator.onLine) initCloud();
  }

  async function openRecovery() {
    navigate('settings');
    $('signedOutCloud').classList.add('hidden');
    $('cloudSubtitle').textContent = 'Проверяем ссылку…';
    try {
      // Isolate recovery from the saved account and all financial state.
      recoveryClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        global: { fetch: cloudFetch },
        auth: { storageKey: 'pulse-recovery', persistSession: false, autoRefreshToken: false, detectSessionInUrl: true }
      });
      const { data, error } = await withCloudTimeout(recoveryClient.auth.getSession());
      if (error || !data?.session?.user) throw error || new Error('Invalid link');
      $('cloudSubtitle').textContent = 'Смена пароля · ' + data.session.user.email;
      $('resetForm').classList.remove('hidden');
    } catch {
      history.replaceState(null, '', location.pathname);
      endRecovery('Не удалось проверить ссылку. Проверь интернет и запроси новое письмо через «Забыли пароль?».', true);
    } finally {
      history.replaceState(null, '', location.pathname);
    }
  }

  async function saveNewPassword(event) {
    event.preventDefault();
    if (!recoveryClient || authBusy) return;
    const password = $('newPassword').value;
    if (password.length < 8) return showCloudMessage('Введи не меньше 8 символов.', true);
    if (password !== $('repeatPassword').value) return showCloudMessage('Пароли не совпадают.', true);
    authBusy = true;
    $('savePassword').disabled = $('cancelReset').disabled = true;
    try {
      const { data, error } = await withCloudTimeout(recoveryClient.auth.updateUser({ password }));
      if (error || !data?.user) throw error || new Error('Update failed');
      $('cloudEmail').value = data.user.email || '';
      endRecovery('Пароль изменён. Для следующего входа используй новый пароль.');
    } catch (error) {
      showCloudMessage(error.code === 'same_password' ? 'Новый пароль должен отличаться от прежнего.' :
        'Не удалось сменить пароль. Попробуй другой пароль или запроси новую ссылку.', true);
    } finally {
      authBusy = false;
      $('savePassword').disabled = $('cancelReset').disabled = false;
    }
  }

  async function signIn() {
    if (authBusy) return;
    navigator.storage?.persist?.().catch(() => {});
    if (!navigator.onLine) return showCloudMessage('Нет интернета. Подключись к сети и повтори попытку.', true);
    const email = $('cloudEmail').value.trim();
    const password = $('cloudPassword').value;
    if (!email || !$('cloudEmail').checkValidity()) return showCloudMessage('Укажи корректный email', true);
    if (password.length < 6) return showCloudMessage('Укажи пароль от 6 символов', true);
    setCloudBusy(true, 'Входим в аккаунт…');
    try {
      if (!supabaseClient) await initCloud();
      if (!supabaseClient) throw new Error('Auth network unavailable');
      const { data, error } = await withCloudTimeout(supabaseClient.auth.signInWithPassword({ email, password }));
      if (error) return showCloudMessage(humanizeAuthError(error), true);
      $('cloudPassword').value = '';
      // The response also contains the session; don't depend on the auth callback alone.
      if (data?.session?.user && currentUser?.id !== data.session.user.id) {
        applySession(data.session.user);
        setTimeout(initCloud, 0);
      }
      showCloudMessage('Вход выполнен. Синхронизируем данные.');
    } catch (error) {
      showCloudMessage(humanizeAuthError(error), true);
    } finally {
      setCloudBusy(false);
    }
  }

  async function signUp() {
    if (authBusy) return;
    navigator.storage?.persist?.().catch(() => {});
    if (!navigator.onLine) return showCloudMessage('Нет интернета. Подключись к сети и повтори попытку.', true);
    const email = $('cloudEmail').value.trim();
    const password = $('cloudPassword').value;
    if (!email || !$('cloudEmail').checkValidity()) return showCloudMessage('Укажи корректный email', true);
    if (password.length < 6) return showCloudMessage('Укажи пароль от 6 символов', true);
    setCloudBusy(true, 'Создаём аккаунт и запрашиваем письмо…');
    try {
      if (!supabaseClient) await initCloud();
      if (!supabaseClient) throw new Error('Auth network unavailable');
      const { data, error } = await withCloudTimeout(supabaseClient.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: window.location.origin + window.location.pathname }
      }));
      if (error) return showCloudMessage(humanizeAuthError(error), true);
      $('cloudPassword').value = '';
      if (data?.session) showCloudMessage('Аккаунт создан. Облачная синхронизация включена.');
      else {
        resendAfter = Date.now() + 60000;
        showCloudMessage('Запрос обработан. Если это новый аккаунт, проверь письмо подтверждения и папку «Спам». Если аккаунт уже существует, войди или восстанови пароль.');
      }
    } catch (error) {
      showCloudMessage(humanizeAuthError(error), true);
    } finally {
      setCloudBusy(false);
    }
  }

  async function resendConfirmation() {
    if (authBusy) return;
    if (!navigator.onLine) return showCloudMessage('Нет интернета. Подключись к сети и повтори попытку.', true);
    const email = $('cloudEmail').value.trim();
    if (!email || !$('cloudEmail').checkValidity()) return showCloudMessage('Укажи корректный email', true);
    if (Date.now() < resendAfter) return showCloudMessage('Подожди минуту перед повторной отправкой', true);
    setCloudBusy(true, 'Запрашиваем повторное письмо…');
    try {
      if (!supabaseClient) await initCloud();
      if (!supabaseClient) throw new Error('Auth network unavailable');
      const { error } = await withCloudTimeout(supabaseClient.auth.resend({
        type: 'signup', email,
        options: { emailRedirectTo: window.location.origin + window.location.pathname }
      }));
      if (error) throw error;
      resendAfter = Date.now() + 60000;
      showCloudMessage('Повторная отправка запрошена. Проверь почту и папку «Спам». Для подтверждённого аккаунта новое письмо не требуется.');
    } catch (error) {
      showCloudMessage(humanizeAuthError(error), true);
    } finally { setCloudBusy(false); }
  }

  async function signOut() {
    if (!supabaseClient) return showCloudMessage('Для выхода подключись к интернету.', true);
    try {
      const { error } = await supabaseClient.auth.signOut();
      if (error) throw error;
      currentUser = null;
      deactivateCloudAccount();
      clearTimeout(syncTimer);
      syncTimer = null;
      pendingPush = false;
      unsubscribeRealtime();
      updateCloudUi();
      showToast('Вы вышли из облачного аккаунта');
    } catch {
      showCloudMessage('Не удалось выйти из аккаунта. Проверь подключение и повтори.', true);
    }
  }

  function setCloudBusy(busy, status = 'Подключаемся к облаку…') {
    authBusy = busy;
    clearTimeout(authSlowTimer);
    authSlowTimer = null;
    $('signedOutCloud')?.setAttribute?.('aria-busy', String(busy));
    $('signInButton').disabled = busy;
    $('signUpButton').disabled = busy;
    $('forgotPassword').disabled = busy;
    $('resendEmailButton').disabled = busy;
    if (busy) {
      showCloudMessage('');
      setSyncState('syncing', status);
      authSlowTimer = setTimeout(() => {
        if (authBusy && !currentUser) $('cloudOperationStatus').textContent = status + ' Связь медленная, продолжаем ждать ответ. Не нужно нажимать повторно.';
      }, 8000);
    } else if (!currentUser) setSyncState('');
  }

  function humanizeAuthError(error = '') {
    const lower = (typeof error === 'string' ? error : `${error.name || ''} ${error.code || ''} ${error.message || ''}`).toLowerCase();
    if (/cloud_timeout|timed out|timeout|aborterror/.test(lower)) return 'Облако не ответило вовремя. Проверь подключение или попробуй другую сеть. Если запрашивал письмо, проверь почту. Данные сохранены на устройстве.';
    if (/failed to fetch|fetcherror|load failed|network|connection/.test(lower)) return 'Не удалось связаться с облаком. Проверь интернет, VPN или попробуй другую сеть. Данные сохранены на устройстве.';
    if (lower.includes('email address not authorized') || lower.includes('email_address_not_authorized')) return 'Supabase не разрешает отправку на этот адрес. Нужно настроить почтовый сервис для приложения.';
    if (lower.includes('sending confirmation email') || lower.includes('smtp')) return 'Не удалось отправить письмо подтверждения. Нужно проверить почтовый сервис приложения.';
    if (lower.includes('email rate limit') || lower.includes('over_email_send_rate_limit')) return 'Лимит отправки писем исчерпан. Подожди час перед следующей попыткой.';
    if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) return 'Email или пароль не принят. Проверь данные либо нажми «Забыли пароль?», чтобы восстановить доступ.';
    if (lower.includes('email not confirmed') || lower.includes('email_not_confirmed')) return 'Сначала подтверди email по ссылке из письма';
    if (lower.includes('user already registered') || lower.includes('user_already_exists')) return 'Аккаунт с таким email уже существует. Войди или восстанови пароль.';
    if (lower.includes('signup_disabled')) return 'Создание аккаунтов временно отключено. Уже зарегистрированные пользователи могут войти.';
    if (lower.includes('otp_expired')) return 'Срок действия ссылки истёк. Запроси новое письмо.';
    if (lower.includes('password')) return 'Пароль должен содержать не меньше 6 символов';
    if (lower.includes('rate')) return 'Слишком много попыток. Попробуй чуть позже';
    return 'Не удалось выполнить операцию. Проверь подключение и данные';
  }

  function showCloudMessage(message, isError = false) {
    $('cloudMessage').textContent = message;
    $('cloudMessage').classList.toggle('error', isError);
  }


  const CLOUD_BASE_PREFIX = 'pulse-finance-cloud-base-';
  let cloudBaseOwner = '';
  let cloudBaseState = null;

  function cloudEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function comparableState(value) {
    if (!value) return null;
    const copy = { ...value };
    delete copy.meta;
    return copy;
  }
  function cloudStateEqual(a, b) { return cloudEqual(comparableState(a), comparableState(b)); }
  function getCloudBase(userId) {
    if (cloudBaseOwner !== userId) {
      cloudBaseOwner = userId;
      cloudBaseState = null;
      try {
        const saved = localStorage.getItem(CLOUD_BASE_PREFIX + userId);
        if (saved) cloudBaseState = normalizeState(JSON.parse(saved));
      } catch (error) { console.warn('Не удалось прочитать облачную базу', error); }
    }
    return cloudBaseState;
  }
  function rememberCloudBase(userId, snapshot) {
    if (currentUser?.id !== userId) return;
    const base = normalizeState(snapshot);
    try {
      localStorage.setItem(CLOUD_BASE_PREFIX + userId, JSON.stringify(base));
      cloudBaseOwner = userId;
      cloudBaseState = base;
    } catch (error) { console.warn('Не удалось сохранить облачную базу', error); }
  }
  function chooseCloudItem(base, local, remote, localTime, remoteTime) {
    if (cloudEqual(local, base)) return remote;
    if (cloudEqual(remote, base) || cloudEqual(local, remote)) return local;
    const localStamp = Date.parse(local?.updatedAt || localTime) || 0;
    const remoteStamp = Date.parse(remote?.updatedAt || remoteTime) || 0;
    return localStamp >= remoteStamp ? local : remote;
  }
  function mergeCloudMap(base, local, remote, localTime, remoteTime) {
    const keys = new Set([...Object.keys(base || {}), ...Object.keys(remote || {}), ...Object.keys(local || {})]);
    const output = {};
    for (const key of keys) {
      const picked = chooseCloudItem(base?.[key], local?.[key], remote?.[key], localTime, remoteTime);
      if (picked !== undefined) output[key] = picked;
    }
    return output;
  }
  function mergeCloudList(base, local, remote, localTime, remoteTime) {
    const asMap = list => Object.fromEntries((Array.isArray(list) ? list : [])
      .filter(item => item && typeof item.id === 'string').map(item => [item.id, item]));
    return Object.values(mergeCloudMap(asMap(base), asMap(local), asMap(remote), localTime, remoteTime));
  }
  function mergeCloudStates(base, local, remote) {
    const previous = base || createInitialState();
    const localTime = local.meta?.updatedAt || '';
    const remoteTime = remote.meta?.updatedAt || '';
    return normalizeState({
      meta: { version: 1, updatedAt: new Date(Math.max(Date.parse(localTime) || 0, Date.parse(remoteTime) || 0, Date.now())).toISOString() },
      settings: {
        defaultBudget: chooseCloudItem(previous.settings?.defaultBudget, local.settings.defaultBudget, remote.settings.defaultBudget, localTime, remoteTime),
        budgets: mergeCloudMap(previous.settings?.budgets, local.settings.budgets, remote.settings.budgets, localTime, remoteTime),
        periodBudgets: mergeCloudMap(previous.settings?.periodBudgets, local.settings.periodBudgets, remote.settings.periodBudgets, localTime, remoteTime),
        defaultPeriodBudgets: mergeCloudMap(previous.settings?.defaultPeriodBudgets, local.settings.defaultPeriodBudgets, remote.settings.defaultPeriodBudgets, localTime, remoteTime),
        categories: mergeCloudList(previous.settings?.categories, local.settings.categories, remote.settings.categories, localTime, remoteTime)
      },
      expenses: mergeCloudList(previous.expenses, local.expenses, remote.expenses, localTime, remoteTime).map(expense => {
        const baseExpense = previous.expenses.find(item => item.id === expense.id);
        const localExpense = local.expenses.find(item => item.id === expense.id);
        const remoteExpense = remote.expenses.find(item => item.id === expense.id);
        if (!localExpense || !remoteExpense) return expense;
        const payments = mergeCloudList(baseExpense ? expensePayments(baseExpense) : [], expensePayments(localExpense), expensePayments(remoteExpense), localTime, remoteTime);
        return { ...expense, payments, cancelled: chooseCloudItem(baseExpense?.cancelled, localExpense.cancelled, remoteExpense.cancelled, localExpense.updatedAt || localTime, remoteExpense.updatedAt || remoteTime) };
      }),
      unplannedExpenses: mergeCloudList(previous.unplannedExpenses, local.unplannedExpenses, remote.unplannedExpenses, localTime, remoteTime),
      repayment: { config: chooseCloudItem(previous.repayment?.config, local.repayment?.config, remote.repayment?.config, localTime, remoteTime), months: mergeCloudList(previous.repayment?.months, local.repayment?.months, remote.repayment?.months, localTime, remoteTime) },
      savings: {
        total: chooseCloudItem(previous.savings?.total, local.savings?.total, remote.savings?.total, localTime, remoteTime) ?? 0,
        categories: mergeCloudList(previous.savings?.categories, local.savings?.categories, remote.savings?.categories, localTime, remoteTime)
      },
      mandatoryPayments: mergeCloudList(previous.mandatoryPayments, local.mandatoryPayments, remote.mandatoryPayments, localTime, remoteTime),
      loans: mergeCloudList(previous.loans, local.loans, remote.loans, localTime, remoteTime)
    });
  }

  function scheduleCloudPush() {
    if (!currentUser || !supabaseClient) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { syncTimer = null; pushCloudState(); }, 700);
  }

  // Compare-and-swap: if another device changed the row, re-read and merge
  // independent record changes instead of silently replacing its snapshot.
  async function syncBidirectional() {
    if (!currentUser || !supabaseClient || !navigator.onLine) return;
    if (syncInFlight) { pendingPush = true; return; }
    syncInFlight = true;
    const userId = currentUser.id;
    setSyncState('syncing', 'Синхронизация...');
    try {
      let finished = false;
      for (let attempt = 0; attempt < 6; attempt++) {
        if (currentUser?.id !== userId) return;
        const revision = localRevision;
        const localSnapshot = JSON.parse(JSON.stringify(state));
        const { data, error } = await withCloudTimeout(supabaseClient
          .from(CLOUD_TABLE)
          .select('payload,updated_at')
          .eq('user_id', userId)
          .maybeSingle());
        if (error) throw error;
        if (currentUser?.id !== userId) return;
        if (revision !== localRevision) { pendingPush = true; return; }
        const remote = data?.payload ? normalizeState(data.payload) : null;
        const merged = remote ? mergeCloudStates(getCloudBase(userId), localSnapshot, remote) : localSnapshot;
        if (remote && cloudStateEqual(merged, remote)) {
          if (!cloudStateEqual(state, remote)) applyRemoteState(remote);
          rememberCloudBase(userId, remote);
          finished = true;
          break;
        }

        const nextTimestamp = new Date(Math.max(Date.now(), (Date.parse(data?.updated_at || 0) || 0) + 1)).toISOString();
        let response;
        if (data) {
          response = await withCloudTimeout(supabaseClient.from(CLOUD_TABLE)
            .update({ payload: merged, updated_at: nextTimestamp })
            .eq('user_id', userId)
            .eq('updated_at', data.updated_at)
            .select('payload,updated_at')
            .maybeSingle());
        } else {
          response = await withCloudTimeout(supabaseClient.from(CLOUD_TABLE)
            .insert({ user_id: userId, payload: merged, updated_at: nextTimestamp })
            .select('payload,updated_at')
            .maybeSingle());
        }
        if (currentUser?.id !== userId) return;
        if (response.error?.code === '23505' || (!response.error && !response.data)) continue;
        if (response.error) throw response.error;
        const accepted = normalizeState(response.data.payload || merged);
        if (localRevision !== revision) {
          applyRemoteState(mergeCloudStates(localSnapshot, state, accepted));
          pendingPush = true;
        } else {
          applyRemoteState(accepted);
        }
        rememberCloudBase(userId, accepted);
        finished = true;
        break;
      }
      if (!finished) throw Object.assign(new Error('Concurrent cloud edits; retry'), { code: 'cloud_conflict' });
      if (currentUser?.id !== userId) return;
      if (!pendingPush) {
        clearRetry();
        setSyncState('online', 'Синхронизировано ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
        showCloudMessage('');
      }
    } catch (error) {
      if (currentUser?.id !== userId) return;
      console.error('Cloud sync failed', error);
      if (error.code === 'cloud_timeout' || /fetch|network|timeout/i.test(error.message)) retryCloud();
      setSyncState('error', 'Не удалось синхронизировать');
      showCloudMessage(humanizeCloudError(error), true);
    } finally {
      syncInFlight = false;
      if (pendingPush && currentUser?.id === userId) { pendingPush = false; scheduleCloudPush(); }
    }
  }

  async function pushCloudState() { return syncBidirectional(); }

  function subscribeRealtime() {
    if (!supabaseClient || !currentUser) return;
    unsubscribeRealtime();
    const subscribedUserId = currentUser.id;
    realtimeChannel = supabaseClient
      .channel('pulse-user-' + currentUser.id)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: CLOUD_TABLE,
        filter: 'user_id=eq.' + currentUser.id
      }, payload => {
        if (currentUser?.id !== subscribedUserId || !payload.new?.payload) return;
        if (syncInFlight) { pendingPush = true; return; }
        // Reconciliation preserves unsent local edits and offline deletions.
        syncBidirectional();
      })
      .subscribe(status => {
        if (currentUser?.id !== subscribedUserId) return;
        if (status === 'SUBSCRIBED') syncBidirectional();
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setSyncState('error', 'Нет связи с облаком. Попробуй синхронизировать вручную.');
      });
  }

  function unsubscribeRealtime() {
    if (supabaseClient && realtimeChannel) supabaseClient.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  function showToast(message, undo = null) {
    const toast = $('toast');
    clearTimeout(toastTimer);
    toast.textContent = message;
    if (undo) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Отменить';
      const generation = accountGeneration;
      button.addEventListener('click', () => {
        if (generation !== accountGeneration || !toast.classList.contains('show') || !toast.contains(button)) return;
        toast.classList.remove('show'); button.remove(); undo();
      }); toast.append(button);
    }
    toast.classList.add('show');
    toastTimer = setTimeout(() => { toast.classList.remove('show'); toast.querySelector('button')?.remove(); }, undo ? 8000 : 5000);
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'\"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '\"': '&quot;' }[char]));
  }

  function escapeAttr(value) {
    return escapeHtml(value);
  }

  function bindVisualViewport() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      // Normalize pinch zoom before measuring the space removed by the keyboard.
      // offsetTop is also changed by panning, so it is not a keyboard measurement.
      const visibleHeight = viewport.height * (viewport.scale || 1);
      const inset = Math.max(0, window.innerHeight - visibleHeight);
      document.documentElement.style.setProperty('--visible-height', `${visibleHeight}px`);
      document.documentElement.style.setProperty('--keyboard-inset', `${inset}px`);
      document.documentElement.classList.toggle('keyboard-open', inset > 100);
      return inset;
    };
    // Let Safari place the caret naturally. Forcing scrollIntoView here can
    // magnify or leave a focused modal offset after the keyboard closes.
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    update();
  }

  function bindEvents() {
    bindVisualViewport();
    applyTheme(theme);
    qsa('[data-theme-choice]').forEach(button=>button.addEventListener('click',()=>applyTheme(button.dataset.themeChoice)));
    $('historyQuery').addEventListener('input',()=>{historyLimit=10;renderHistory();});
    qsa('[data-history-filter]').forEach(button=>button.addEventListener('click',()=>{historyFilter=button.dataset.historyFilter;historyLimit=10;renderHistory();}));
    $('historyMore').addEventListener('click',()=>{historyLimit+=10;renderHistory();});
    $('toggleHistory').addEventListener('click', toggleHistory);
    $('trendChart').addEventListener('click',event=>{
      const button=event.target.closest('[data-trend-date]');if(!button)return;
      const date=button.dataset.trendDate;
      selectedPeriod=date.endsWith('-07')?'early':'late';setSelectedMonth(date.slice(0,7));
    });
    for(const id of ['recentOperations','historyList']) $(id).addEventListener('click',event=>{
      const button=event.target.closest('[data-history-id]');if(button)openExpenseDialog(button.dataset.historyId);
    });
    qsa('dialog').forEach(dialog => {
      dialog.addEventListener('cancel', event => { event.preventDefault(); closeSheet(dialog); });
      dialog.addEventListener('submit', event => {
        if (closingSheets.has(dialog)) { event.preventDefault(); event.stopImmediatePropagation(); }
      }, true);
    });
    qsa('[data-nav]').forEach(button => button.addEventListener('click', () => {
      navigate(button.dataset.nav);
    }));
    qsa('[data-open-expense]').forEach(button => button.addEventListener('click', () => openExpenseDialog()));
    qsa('[data-close-dialog]').forEach(button => button.addEventListener('click', closeExpenseDialog));
    qsa('[data-close-category]').forEach(button => button.addEventListener('click', () => closeSheet($('categoryDialog'))));

    [['overviewPrevMonth', -1], ['overviewNextMonth', 1]].forEach(([id, delta]) => $(id).addEventListener('click', () => setSelectedMonth(addMonths(selectedMonth, delta))));
    $('overviewMonthLabel').addEventListener('click', goCurrentMonth);
    $('expensePeriodTabs').querySelectorAll('[data-period]').forEach(tab => {
      tab.addEventListener('click', () => setExpensePeriod(tab.dataset.period));
      tab.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 'early' : event.key === 'End' ? 'late'
          : event.key === 'ArrowRight' ? 'late' : 'early';
        setExpensePeriod(next);
        $('expensePeriodTabs').querySelector('[data-period="' + next + '"]').focus();
      });
    });

    for (const [form, error] of [['expenseForm','expenseError'],['budgetForm','budgetSaveError'],['categoryForm','categoryError']]) {
      $(form).addEventListener('input', () => { $(error).textContent = ''; });
    }
    $('expenseForm').addEventListener('submit', saveExpense);
    $('deleteExpenseButton').addEventListener('click', deleteExpense);
    $('budgetForm').addEventListener('submit', saveBudget);
    for (const [input, error] of [['expenseAmount', 'expenseAmountError'], ['budgetInput', 'budgetError'], ['budgetInputLate', 'budgetErrorLate']]) {
      $(input).addEventListener('input', () => {
        $(error).textContent = '';
        $(input).removeAttribute('aria-invalid');
      });
    }
    $('budgetInput').addEventListener('input', renderBudgetPreview);
    $('budgetInputLate').addEventListener('input', renderBudgetPreview);
    $('openBudgetButton').addEventListener('click', openBudgetDialog);
    $('budgetSettingsCard').addEventListener('click', openBudgetDialog);
    $('closeBudgetButton').addEventListener('click', () => closeSheet($('budgetDialog')));
    $('categoriesCard').addEventListener('click', () => { $('categoryManageError').textContent = ''; showSheet($('categoriesDialog')); });
    $('expenseForm').addEventListener('change', event => {
      if (event.target.name === 'expenseSection' && event.target.value !== 'other'
          && !$('expenseId').value && !$('categoryPicker').dataset.chosen) {
        selectPaymentCategory(event.target.value);
        renderCategoryPicker();
      }
    });
    $('categoryPicker').addEventListener('change', () => { $('categoryPicker').dataset.chosen = '1'; });
    $('categoryPicker').addEventListener('change', () => { selectedCategoryId = $('categoryPicker').value; });
    $('closeCategoriesButton').addEventListener('click', () => closeSheet($('categoriesDialog')));
    $('categoriesDialog').addEventListener('click', event => {
      if (event.target !== $('categoriesDialog')) return;
      const rect = $('categoriesDialog').getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeSheet($('categoriesDialog'));
    });
    $('addCategoryButton').addEventListener('click', openCategoryDialog);
    $('plannedCreateCategory').addEventListener('click', openCategoryDialog);
    $('categoryEmoji').addEventListener('input',updateCategoryEmojiChoices);
    $('categoryEmojiPresets').addEventListener('click',event=>{
      const button=event.target.closest('[data-category-emoji]');
      if(!button)return;
      $('categoryEmoji').value=button.dataset.categoryEmoji;
      updateCategoryEmojiChoices();
    });
    $('categoryForm').addEventListener('submit', saveCategory);

    $('signedOutCloud').addEventListener('submit', event => { event.preventDefault(); signIn(); });
    $('retryCloudButton').addEventListener('click', initCloud);
    $('forgotPassword').addEventListener('click', requestPasswordReset);
    $('resetForm').addEventListener('submit', saveNewPassword);
    $('cancelReset').addEventListener('click', () => endRecovery('Смена пароля отменена.'));
    $('signUpButton').addEventListener('click', signUp);
    $('resendEmailButton').addEventListener('click', resendConfirmation);
    $('signOutButton').addEventListener('click', signOut);
    $('syncNowButton').addEventListener('click', initCloud);

    $('exportButton').addEventListener('click', exportData);
    $('importButton').addEventListener('click', () => $('importFile').click());
    $('importFile').addEventListener('change', event => importData(event.target.files?.[0]));

    $('budgetDialog').addEventListener('click', event => {
      if (event.target !== $('budgetDialog')) return;
      const rect = $('budgetDialog').getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeSheet($('budgetDialog'));
    });
    $('expenseDialog').addEventListener('click', event => {
      if (event.target !== $('expenseDialog')) return;
      const rect = $('expenseDialog').getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside) closeExpenseDialog();
    });
    $('categoryDialog').addEventListener('click', event => {
      const rect = $('categoryDialog').getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside) closeSheet($('categoryDialog'));
    });

    let resumeTimer;
    function resumeCloud() {
      refreshDay();
      clearTimeout(resumeTimer);
      if (!document.hidden && !recoveryClient) resumeTimer = setTimeout(initCloud, 200);
    }
    window.addEventListener('pageshow', event => { if (event.persisted) resumeCloud(); });
    window.addEventListener('focus', resumeCloud);
    document.addEventListener('visibilitychange', resumeCloud);
    window.addEventListener('online', resumeCloud);
    window.addEventListener('offline', () => {
      if (currentUser) setSyncState('error', 'Офлайн. Изменения сохраняются локально');
    });
  }

  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    try {
      await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    } catch (error) {
      console.warn('Service worker registration failed', error);
    }
  }

  function bootstrap() {
    bindEvents();
    renderAll();
    registerServiceWorker();
    const callback = new URLSearchParams(window.location.hash.slice(1));
    const callbackError = callback.get('error_code') || callback.get('error_description') || callback.get('error');
    window.addEventListener('hashchange', () => {
      if (location.hash === '#login') {
        navigate('settings');
        history.replaceState(null, '', location.pathname);
      }
    });
    if (location.hash === '#login') {
      navigate('settings');
      history.replaceState(null, '', location.pathname);
    }
    if (!callbackError && callback.get('type') === 'recovery' && callback.has('access_token')) {
      return openRecovery();
    }
    if (callbackError) {
      navigate('settings');
      showCloudMessage(humanizeAuthError(callbackError), true);
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } else if (callback.has('access_token')) navigate('settings');
    // Open only the local snapshot belonging to the saved session.
    // Cloud access still requires a valid token from getSession().
    const user = cachedUser();
    if (user && !callback.has('access_token')) {
      try { applySession(user); } catch { /* connectCloud reports storage errors */ }
      setSyncState(navigator.onLine ? 'syncing' : 'error', navigator.onLine ? 'Подключаемся…' : 'Офлайн. Изменения сохраняются локально');
    }
    if (navigator.onLine) initCloud();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  else bootstrap();
})();

