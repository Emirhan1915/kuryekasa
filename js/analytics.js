import {
  EXPENSE_CATEGORIES,
  getMonthBounds,
  getWeekBounds,
  parseDateKey,
  shiftDateKey,
  shiftMonthKey,
  toLocalDateKey,
  toMonthKey
} from './storage.js';

const currencyFormatter = new Intl.NumberFormat('tr-TR', {
  style: 'currency',
  currency: 'TRY',
  maximumFractionDigits: 0
});

const numberFormatter = new Intl.NumberFormat('tr-TR', {
  maximumFractionDigits: 1
});

const monthNameFormatter = new Intl.DateTimeFormat('tr-TR', {
  month: 'long',
  year: 'numeric'
});

const shortMonthFormatter = new Intl.DateTimeFormat('tr-TR', {
  month: 'short'
});

const fullDateFormatter = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'long',
  weekday: 'long'
});

const shortDateFormatter = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short'
});

export function formatTL(amount) {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return currencyFormatter.format(safe);
}

export function formatSignedTL(amount) {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  if (safe > 0) return `+${currencyFormatter.format(safe)}`;
  return currencyFormatter.format(safe);
}

export function formatNum(n) {
  return numberFormatter.format(Number.isFinite(n) ? n : 0);
}

export function formatMonthLabel(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const str = monthNameFormatter.format(new Date(y, m - 1, 15, 12));
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function formatShortMonth(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const str = shortMonthFormatter.format(new Date(y, m - 1, 15, 12));
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function formatFullDate(dateKey) {
  const str = fullDateFormatter.format(parseDateKey(dateKey));
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function formatShortDate(dateKey) {
  return shortDateFormatter.format(parseDateKey(dateKey));
}

export function calcDelta(current, previous) {
  const diff = current - previous;
  let pct = null;
  if (previous !== 0) {
    pct = (diff / Math.abs(previous)) * 100;
  } else if (current > 0) {
    pct = 100;
  } else if (current < 0) {
    pct = -100;
  }
  return {
    diff,
    pct,
    direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat'
  };
}

export function formatPct(pct) {
  if (pct === null || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}%${Math.abs(pct) >= 100 ? Math.round(pct) : pct.toFixed(1).replace('.', ',')}`;
}

export function computeDayStats(state, dateKey) {
  const day = state.days[dateKey];
  const shopMap = new Map(state.shops.map((s) => [s.id, s]));

  let totalPackages = 0;
  let packageRevenue = 0;
  let baseFeeRevenue = 0;
  let paidAmount = 0;
  const perShop = [];

  if (day && day.deliveries) {
    for (const [shopId, entry] of Object.entries(day.deliveries)) {
      const count = Math.max(0, Number(entry.count) || 0);
      const unitPrice = Math.max(0, Number(entry.unitPrice) || 0);
      const baseFee = entry.baseFeeApplied ? Math.max(0, Number(entry.baseFee) || 0) : 0;
      const pkgRev = count * unitPrice;
      const total = pkgRev + baseFee;

      if (count === 0 && baseFee === 0) continue;

      const shop = shopMap.get(shopId);
      totalPackages += count;
      packageRevenue += pkgRev;
      baseFeeRevenue += baseFee;
      if (entry.paid) paidAmount += total;

      perShop.push({
        shopId,
        shopName: shop?.name || entry.shopNameSnapshot || 'Silinmiş Dükkan',
        color: shop?.color || '#64748b',
        paymentNote: shop?.paymentNote || '',
        count,
        unitPrice,
        baseFee,
        baseFeeApplied: Boolean(entry.baseFeeApplied),
        total,
        paid: Boolean(entry.paid)
      });
    }
  }

  perShop.sort((a, b) => b.total - a.total);

  const shopRevenue = packageRevenue + baseFeeRevenue;
  const unpaidAmount = Math.max(0, shopRevenue - paidAmount);
  const tips = Math.max(0, Number(day?.tips) || 0);
  const grossIncome = shopRevenue + tips;
  const expenses = Array.isArray(day?.expenses) ? day.expenses : [];
  const totalExpenses = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const netProfit = grossIncome - totalExpenses;
  const hasActivity = totalPackages > 0 || baseFeeRevenue > 0 || tips > 0 || totalExpenses > 0;

  return {
    dateKey,
    totalPackages,
    packageRevenue,
    baseFeeRevenue,
    shopRevenue,
    paidAmount,
    unpaidAmount,
    tips,
    grossIncome,
    expenses,
    totalExpenses,
    netProfit,
    perShop,
    note: day?.note || '',
    hasActivity
  };
}

export function computeRangeStats(state, startKey, endKey, { fixedCost = 0 } = {}) {
  let totalPackages = 0;
  let shopRevenue = 0;
  let tips = 0;
  let grossIncome = 0;
  let dailyExpenses = 0;
  let workedDays = 0;
  let paidAmount = 0;
  let unpaidAmount = 0;
  let bestDay = null;

  const shopTotals = new Map();
  const expenseTotals = new Map();
  const dailySeries = [];

  let cursor = startKey;
  let guard = 0;
  while (cursor <= endKey && guard < 400) {
    guard++;
    const ds = computeDayStats(state, cursor);
    dailySeries.push(ds);

    if (ds.hasActivity) {
      workedDays++;
      totalPackages += ds.totalPackages;
      shopRevenue += ds.shopRevenue;
      tips += ds.tips;
      grossIncome += ds.grossIncome;
      dailyExpenses += ds.totalExpenses;
      paidAmount += ds.paidAmount;
      unpaidAmount += ds.unpaidAmount;

      if (!bestDay || ds.netProfit > bestDay.netProfit) {
        bestDay = {
          dateKey: cursor,
          netProfit: ds.netProfit,
          totalPackages: ds.totalPackages,
          grossIncome: ds.grossIncome
        };
      }

      for (const s of ds.perShop) {
        const prev = shopTotals.get(s.shopId) || {
          shopId: s.shopId,
          shopName: s.shopName,
          color: s.color,
          packages: 0,
          revenue: 0,
          paid: 0,
          unpaid: 0
        };
        prev.packages += s.count;
        prev.revenue += s.total;
        if (s.paid) prev.paid += s.total;
        else prev.unpaid += s.total;
        shopTotals.set(s.shopId, prev);
      }

      for (const exp of ds.expenses) {
        const prev = expenseTotals.get(exp.category) || 0;
        expenseTotals.set(exp.category, prev + (Number(exp.amount) || 0));
      }
    }

    cursor = shiftDateKey(cursor, 1);
  }

  const appliedFixed = workedDays > 0 ? Math.max(0, fixedCost) : 0;
  if (appliedFixed > 0) {
    expenseTotals.set('vergi', (expenseTotals.get('vergi') || 0) + appliedFixed);
  }

  const totalExpenses = dailyExpenses + appliedFixed;
  const netProfit = grossIncome - totalExpenses;

  const shopBreakdown = [...shopTotals.values()]
    .map((item) => ({
      ...item,
      share: shopRevenue > 0 ? (item.revenue / shopRevenue) * 100 : 0
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const categoryMap = new Map(EXPENSE_CATEGORIES.map((c) => [c.id, c]));
  const expenseBreakdown = [...expenseTotals.entries()]
    .map(([categoryId, amount]) => {
      const meta = categoryMap.get(categoryId) || { id: categoryId, label: 'Diğer', icon: '📦', color: '#64748b' };
      return {
        categoryId,
        label: meta.label,
        icon: meta.icon,
        color: meta.color,
        amount,
        share: totalExpenses > 0 ? (amount / totalExpenses) * 100 : 0
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return {
    startKey,
    endKey,
    totalPackages,
    shopRevenue,
    tips,
    grossIncome,
    dailyExpenses,
    fixedCosts: appliedFixed,
    totalExpenses,
    netProfit,
    paidAmount,
    unpaidAmount,
    workedDays,
    avgDailyProfit: workedDays > 0 ? netProfit / workedDays : 0,
    avgDailyPackages: workedDays > 0 ? totalPackages / workedDays : 0,
    avgProfitPerPackage: totalPackages > 0 ? netProfit / totalPackages : 0,
    bestDay,
    shopBreakdown,
    expenseBreakdown,
    dailySeries
  };
}

export function computeMonthStats(state, monthKey) {
  const { startKey, endKey } = getMonthBounds(monthKey);
  const fixedCost = state.settings.includeFixedInProfit ? state.settings.monthlyFixedCosts : 0;
  return {
    monthKey,
    label: formatMonthLabel(monthKey),
    shortLabel: formatShortMonth(monthKey),
    ...computeRangeStats(state, startKey, endKey, { fixedCost })
  };
}

export function computeAnalyticsSummary(state, selectedMonthKey, referenceDateKey = toLocalDateKey()) {
  const currentMonth = computeMonthStats(state, selectedMonthKey);
  const prevMonthKey = shiftMonthKey(selectedMonthKey, -1);
  const prevMonth = computeMonthStats(state, prevMonthKey);
  const monthDelta = calcDelta(currentMonth.netProfit, prevMonth.netProfit);
  const monthPkgDelta = calcDelta(currentMonth.totalPackages, prevMonth.totalPackages);

  // Daily comparison: reference day vs yesterday
  const todayStats = computeDayStats(state, referenceDateKey);
  const yesterdayKey = shiftDateKey(referenceDateKey, -1);
  const yesterdayStats = computeDayStats(state, yesterdayKey);
  const dayDelta = calcDelta(todayStats.netProfit, yesterdayStats.netProfit);

  // Weekly comparison: Mon-Sun week of referenceDateKey vs previous week
  const thisWeekBounds = getWeekBounds(referenceDateKey);
  const prevWeekRef = shiftDateKey(thisWeekBounds.startKey, -7);
  const prevWeekBounds = getWeekBounds(prevWeekRef);
  const thisWeek = computeRangeStats(state, thisWeekBounds.startKey, thisWeekBounds.endKey);
  const prevWeek = computeRangeStats(state, prevWeekBounds.startKey, prevWeekBounds.endKey);
  const weekDelta = calcDelta(thisWeek.netProfit, prevWeek.netProfit);

  // Last 8 weeks ending with week containing end of selectedMonth (or referenceDate if current month)
  const isCurrentMonth = selectedMonthKey === toMonthKey(referenceDateKey);
  const weekAnchor = isCurrentMonth ? referenceDateKey : getMonthBounds(selectedMonthKey).endKey;
  const anchorWeek = getWeekBounds(weekAnchor);
  const weeklySeries = [];
  for (let i = 7; i >= 0; i--) {
    const startKey = shiftDateKey(anchorWeek.startKey, -7 * i);
    const endKey = shiftDateKey(startKey, 6);
    const stats = computeRangeStats(state, startKey, endKey);
    const label = `${formatShortDate(startKey)} - ${formatShortDate(endKey)}`;
    const shortLabel = formatShortDate(startKey).replace(' ', '\n');
    weeklySeries.push({
      startKey,
      endKey,
      label,
      shortLabel,
      ...stats
    });
  }
  for (let i = 0; i < weeklySeries.length; i++) {
    const prev = i > 0 ? weeklySeries[i - 1] : null;
    weeklySeries[i].delta = prev ? calcDelta(weeklySeries[i].netProfit, prev.netProfit) : null;
  }

  // Last 6 months ending at selectedMonthKey
  const monthlySeries = [];
  for (let i = 5; i >= 0; i--) {
    const mk = shiftMonthKey(selectedMonthKey, -i);
    monthlySeries.push(computeMonthStats(state, mk));
  }
  for (let i = 0; i < monthlySeries.length; i++) {
    const prev = i > 0 ? monthlySeries[i - 1] : null;
    monthlySeries[i].delta = prev ? calcDelta(monthlySeries[i].netProfit, prev.netProfit) : null;
  }

  // Average net profit of previous active months (excluding selectedMonth)
  const prevActiveMonths = monthlySeries.slice(0, -1).filter((m) => m.workedDays > 0);
  const avgPrevMonthProfit = prevActiveMonths.length > 0
    ? prevActiveMonths.reduce((s, m) => s + m.netProfit, 0) / prevActiveMonths.length
    : 0;
  const vsAvgMonthDelta = calcDelta(currentMonth.netProfit, avgPrevMonthProfit);

  return {
    selectedMonthKey,
    currentMonth,
    prevMonth,
    monthDelta,
    monthPkgDelta,
    todayStats,
    yesterdayStats,
    dayDelta,
    thisWeek,
    prevWeek,
    weekDelta,
    weeklySeries,
    monthlySeries,
    avgPrevMonthProfit,
    vsAvgMonthDelta
  };
}

export function buildMonthCsv(state, monthKey) {
  const month = computeMonthStats(state, monthKey);
  const header = [
    'Tarih',
    'Toplam Paket',
    'Dükkan Alacağı (TL)',
    'Bahşiş (TL)',
    'Brüt Gelir (TL)',
    'Günlük Gider (TL)',
    'Net Kâr (TL)',
    'Tahsil Edilen (TL)',
    'Kalan Alacak (TL)',
    'Not'
  ];
  const rows = [header];
  for (const day of month.dailySeries) {
    if (!day.hasActivity) continue;
    rows.push([
      day.dateKey,
      day.totalPackages,
      Math.round(day.shopRevenue),
      Math.round(day.tips),
      Math.round(day.grossIncome),
      Math.round(day.totalExpenses),
      Math.round(day.netProfit),
      Math.round(day.paidAmount),
      Math.round(day.unpaidAmount),
      `"${(day.note || '').replace(/"/g, '""')}"`
    ]);
  }
  return '\uFEFF' + rows.map((r) => r.join(';')).join('\r\n');
}
