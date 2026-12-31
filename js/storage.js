export const STORAGE_KEY = 'kuryekasa_data_v1';

export const SHOP_COLORS = [
  { hex: '#10b981', name: 'Zümrüt' },
  { hex: '#f59e0b', name: 'Kehribar' },
  { hex: '#3b82f6', name: 'Mavi' },
  { hex: '#ef4444', name: 'Kırmızı' },
  { hex: '#8b5cf6', name: 'Mor' },
  { hex: '#ec4899', name: 'Pembe' },
  { hex: '#06b6d4', name: 'Turkuaz' },
  { hex: '#f97316', name: 'Turuncu' }
];

export const EXPENSE_CATEGORIES = [
  { id: 'yakit', label: 'Yakıt / Benzin', icon: '⛽', color: '#f59e0b' },
  { id: 'yemek', label: 'Yemek / Çay', icon: '🍽️', color: '#3b82f6' },
  { id: 'bakim', label: 'Bakım / Yağ / Lastik', icon: '🔧', color: '#ef4444' },
  { id: 'vergi', label: 'Bağ-Kur / Muhasebe', icon: '🧾', color: '#8b5cf6' },
  { id: 'diger', label: 'Diğer Masraf', icon: '📦', color: '#64748b' }
];

export function toLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function shiftDateKey(dateKey, deltaDays) {
  const dt = parseDateKey(dateKey);
  dt.setDate(dt.getDate() + deltaDays);
  return toLocalDateKey(dt);
}

export function toMonthKey(dateKey) {
  return dateKey.slice(0, 7);
}

export function shiftMonthKey(monthKey, deltaMonths) {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1 + deltaMonths, 1, 12, 0, 0, 0);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function getMonthBounds(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const start = new Date(y, m - 1, 1, 12, 0, 0, 0);
  const end = new Date(y, m, 0, 12, 0, 0, 0);
  return {
    startKey: toLocalDateKey(start),
    endKey: toLocalDateKey(end),
    daysInMonth: end.getDate()
  };
}

export function getWeekBounds(dateKey) {
  const dt = parseDateKey(dateKey);
  const day = dt.getDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(dt);
  mon.setDate(dt.getDate() + diffToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  return {
    startKey: toLocalDateKey(mon),
    endKey: toLocalDateKey(sun)
  };
}

export function createEmptyState() {
  return {
    version: 1,
    settings: {
      courierName: '',
      monthlyTarget: 45000,
      monthlyFixedCosts: 0,
      includeFixedInProfit: true
    },
    shops: [],
    days: {}
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    return normalizeState(parsed);
  } catch (err) {
    console.error('Veri okunamadı:', err);
    return createEmptyState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (err) {
    console.error('Veri kaydedilemedi:', err);
    return false;
  }
}

export function normalizeState(raw) {
  const base = createEmptyState();
  if (!raw || typeof raw !== 'object') return base;

  const settings = {
    courierName: typeof raw.settings?.courierName === 'string' ? raw.settings.courierName : '',
    monthlyTarget: Number.isFinite(Number(raw.settings?.monthlyTarget)) ? Math.max(0, Number(raw.settings.monthlyTarget)) : 45000,
    monthlyFixedCosts: Number.isFinite(Number(raw.settings?.monthlyFixedCosts)) ? Math.max(0, Number(raw.settings.monthlyFixedCosts)) : 0,
    includeFixedInProfit: raw.settings?.includeFixedInProfit !== false
  };

  const shops = Array.isArray(raw.shops)
    ? raw.shops
        .filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string')
        .map((s) => ({
          id: s.id,
          name: s.name.trim(),
          pricePerPackage: Math.max(0, Number(s.pricePerPackage) || 0),
          dailyBaseFee: Math.max(0, Number(s.dailyBaseFee) || 0),
          color: typeof s.color === 'string' ? s.color : SHOP_COLORS[0].hex,
          paymentNote: typeof s.paymentNote === 'string' ? s.paymentNote.trim() : '',
          archived: Boolean(s.archived),
          createdAt: typeof s.createdAt === 'string' ? s.createdAt : toLocalDateKey()
        }))
    : [];

  const days = {};
  if (raw.days && typeof raw.days === 'object') {
    for (const [dateKey, day] of Object.entries(raw.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !day || typeof day !== 'object') continue;
      const deliveries = {};
      if (day.deliveries && typeof day.deliveries === 'object') {
        for (const [shopId, entry] of Object.entries(day.deliveries)) {
          if (!entry || typeof entry !== 'object') continue;
          deliveries[shopId] = {
            count: Math.max(0, Math.round(Number(entry.count) || 0)),
            unitPrice: Math.max(0, Number(entry.unitPrice) || 0),
            baseFee: Math.max(0, Number(entry.baseFee) || 0),
            baseFeeApplied: Boolean(entry.baseFeeApplied),
            paid: Boolean(entry.paid),
            shopNameSnapshot: typeof entry.shopNameSnapshot === 'string' ? entry.shopNameSnapshot : ''
          };
        }
      }
      const expenses = Array.isArray(day.expenses)
        ? day.expenses
            .filter((e) => e && Number(e.amount) > 0)
            .map((e) => ({
              id: typeof e.id === 'string' ? e.id : uid('exp'),
              category: typeof e.category === 'string' ? e.category : 'diger',
              label: typeof e.label === 'string' ? e.label.trim() : '',
              amount: Math.max(0, Number(e.amount) || 0),
              createdAt: Number(e.createdAt) || Date.now()
            }))
        : [];
      days[dateKey] = {
        deliveries,
        tips: Math.max(0, Number(day.tips) || 0),
        expenses,
        note: typeof day.note === 'string' ? day.note : ''
      };
    }
  }

  return { version: 1, settings, shops, days };
}

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function ensureDay(state, dateKey) {
  if (!state.days[dateKey]) {
    state.days[dateKey] = {
      deliveries: {},
      tips: 0,
      expenses: [],
      note: ''
    };
  }
  return state.days[dateKey];
}

/**
 * Generates realistic 4-month Turkish courier demo data ending on todayKey.
 * Uses a deterministic PRNG so demo previews stay crisp and predictable.
 */
export function generateDemoState(todayKey = toLocalDateKey()) {
  let seed = 20261231;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;

  const shops = [
    {
      id: 'shop_usta_doner',
      name: 'Usta Döner & Kebap',
      pricePerPackage: 75,
      dailyBaseFee: 0,
      color: '#10b981',
      paymentNote: 'Gün sonu nakit',
      archived: false,
      createdAt: shiftDateKey(todayKey, -120)
    },
    {
      id: 'shop_burger_lab',
      name: 'Burger Lab',
      pricePerPackage: 85,
      dailyBaseFee: 0,
      color: '#f59e0b',
      paymentNote: 'Gün sonu IBAN',
      archived: false,
      createdAt: shiftDateKey(todayKey, -120)
    },
    {
      id: 'shop_napoli_pizza',
      name: 'Napoli Pizza',
      pricePerPackage: 70,
      dailyBaseFee: 250,
      color: '#ef4444',
      paymentNote: 'Haftalık Pazartesi',
      archived: false,
      createdAt: shiftDateKey(todayKey, -110)
    },
    {
      id: 'shop_hizli_market',
      name: 'Mahalle Hızlı Market',
      pricePerPackage: 65,
      dailyBaseFee: 0,
      color: '#3b82f6',
      paymentNote: 'Gün sonu nakit',
      archived: false,
      createdAt: shiftDateKey(todayKey, -95)
    }
  ];

  const days = {};
  // Fill 105 days ending today
  for (let offset = -105; offset <= 0; offset++) {
    const dateKey = shiftDateKey(todayKey, offset);
    const dt = parseDateKey(dateKey);
    const dow = dt.getDay(); // 0 Sun .. 6 Sat

    // Courier takes roughly 1 day off per week (usually Tuesday) except today
    if (offset < 0 && dow === 2 && rand() < 0.72) continue;

    // Gradual upward growth across months so comparisons feel realistic
    const progressFactor = 0.86 + ((offset + 105) / 105) * 0.24;
    const weekendBoost = dow === 5 || dow === 6 || dow === 0 ? 1.28 : 1.0;
    const scale = progressFactor * weekendBoost;

    const deliveries = {};
    const c1 = Math.max(4, Math.round(randInt(10, 18) * scale));
    const c2 = Math.max(2, Math.round(randInt(6, 13) * scale));
    const c3 = rand() < 0.78 || offset === 0 ? Math.max(3, Math.round(randInt(5, 11) * scale)) : 0;
    const c4 = rand() < 0.65 || offset === 0 ? Math.max(2, Math.round(randInt(4, 10) * scale)) : 0;

    const isPast = offset < 0;
    deliveries[shops[0].id] = {
      count: c1,
      unitPrice: shops[0].pricePerPackage,
      baseFee: 0,
      baseFeeApplied: false,
      paid: isPast ? true : true,
      shopNameSnapshot: shops[0].name
    };
    deliveries[shops[1].id] = {
      count: c2,
      unitPrice: shops[1].pricePerPackage,
      baseFee: 0,
      baseFeeApplied: false,
      paid: isPast ? true : false,
      shopNameSnapshot: shops[1].name
    };
    if (c3 > 0) {
      deliveries[shops[2].id] = {
        count: c3,
        unitPrice: shops[2].pricePerPackage,
        baseFee: shops[2].dailyBaseFee,
        baseFeeApplied: true,
        paid: isPast ? true : false,
        shopNameSnapshot: shops[2].name
      };
    }
    if (c4 > 0) {
      deliveries[shops[3].id] = {
        count: c4,
        unitPrice: shops[3].pricePerPackage,
        baseFee: 0,
        baseFeeApplied: false,
        paid: isPast ? true : false,
        shopNameSnapshot: shops[3].name
      };
    }

    const totalPkgs = c1 + c2 + c3 + c4;
    const expenses = [];
    // Fuel expense proportional to packages
    const fuel = Math.round((totalPkgs * 5.8 + randInt(25, 70)) / 10) * 10;
    expenses.push({
      id: uid('exp'),
      category: 'yakit',
      label: 'Benzin',
      amount: fuel,
      createdAt: dt.getTime()
    });

    if (rand() < 0.85 || offset === 0) {
      expenses.push({
        id: uid('exp'),
        category: 'yemek',
        label: 'Yemek & Çay',
        amount: randInt(11, 22) * 10,
        createdAt: dt.getTime() + 1000
      });
    }

    // Periodic maintenance (oil change / brake pads)
    if (offset !== 0 && Math.abs(offset) % 21 === 4) {
      expenses.push({
        id: uid('exp'),
        category: 'bakim',
        label: 'Motor Yağ & Bakım',
        amount: randInt(55, 95) * 10,
        createdAt: dt.getTime() + 2000
      });
    }

    const tips = Math.round((randInt(40, 180) * weekendBoost) / 10) * 10;

    days[dateKey] = {
      deliveries,
      tips,
      expenses,
      note: offset === 0 ? 'Akşam yoğunluğu güzel geçti.' : ''
    };
  }

  return {
    version: 1,
    settings: {
      courierName: 'Esnaf Kurye',
      monthlyTarget: 55000,
      monthlyFixedCosts: 7500,
      includeFixedInProfit: true
    },
    shops,
    days
  };
}

export function exportStateJson(state) {
  return JSON.stringify(state, null, 2);
}
