import {
  EXPENSE_CATEGORIES,
  SHOP_COLORS,
  createEmptyState,
  ensureDay,
  exportStateJson,
  generateDemoState,
  loadState,
  normalizeState,
  saveState,
  shiftDateKey,
  shiftMonthKey,
  toLocalDateKey,
  toMonthKey,
  uid
} from './storage.js';
import {
  buildMonthCsv,
  calcDelta,
  computeAnalyticsSummary,
  computeDayStats,
  formatFullDate,
  formatMonthLabel,
  formatNum,
  formatPct,
  formatShortDate,
  formatSignedTL,
  formatTL
} from './analytics.js';
import { renderDailyChart, renderMonthlyChart, renderWeeklyChart } from './charts.js';
import {
  initAccessibleFormValidation,
  initDialogLightDismissFallback,
  initPwa,
  initThemeControl
} from './pwa.js';

// ============================================================================
// Application State
// ============================================================================
let state = loadState();
const todayKey = toLocalDateKey();
let activeTab = 'today';
let selectedDateKey = todayKey;
let selectedMonthKey = toMonthKey(todayKey);
let chartMode = 'daily'; // 'daily' | 'weekly' | 'monthly'
let selectedShopColor = SHOP_COLORS[0].hex;

const expenseCategoryMap = new Map(EXPENSE_CATEGORIES.map((c) => [c.id, c]));

// ============================================================================
// Utilities
// ============================================================================
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 2800);
}

function persist() {
  saveState(state);
}

function setDeltaPill(el, delta, emptyText = 'Karşılaştırma yok') {
  el.classList.remove('is-up', 'is-down');
  if (!delta || (delta.diff === 0 && delta.pct === null)) {
    el.textContent = emptyText;
    return;
  }
  if (delta.direction === 'up') {
    el.classList.add('is-up');
    el.textContent = `▲ ${formatSignedTL(delta.diff)} (${formatPct(delta.pct)})`;
  } else if (delta.direction === 'down') {
    el.classList.add('is-down');
    el.textContent = `▼ ${formatSignedTL(delta.diff)} (${formatPct(delta.pct)})`;
  } else {
    el.textContent = '0 ₺ (Aynı)';
  }
}

function openConfirm({ title, message, confirmLabel = 'Onayla', onConfirm }) {
  const dialog = document.getElementById('confirm-dialog');
  document.getElementById('confirm-dialog-title').textContent = title;
  document.getElementById('confirm-dialog-message').textContent = message;
  document.getElementById('confirm-ok-btn').textContent = confirmLabel;

  const handleClose = () => {
    const val = dialog.returnValue;
    dialog.returnValue = '';
    if (val === 'confirm') onConfirm();
  };

  dialog.addEventListener('close', handleClose, { once: true });
  dialog.showModal();
}

// ============================================================================
// Navigation
// ============================================================================
function switchTab(tabName) {
  if (!['today', 'analytics', 'shops', 'settings'].includes(tabName)) tabName = 'today';
  activeTab = tabName;

  document.querySelectorAll('.tab-panel').forEach((panel) => {
    const isMatch = panel.dataset.panel === tabName;
    panel.hidden = !isMatch;
    panel.classList.toggle('is-active', isMatch);
  });

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    const isMatch = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', isMatch);
    if (isMatch) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  renderAll();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// ============================================================================
// Renderers
// ============================================================================
function renderBrandSubtitle() {
  const sub = document.getElementById('brand-subtitle');
  sub.textContent = state.settings.courierName ? state.settings.courierName : 'Esnaf Kurye Hesap';
}

function renderTodayView() {
  // Date header
  const relBadge = document.getElementById('date-relative-badge');
  const dateText = document.getElementById('date-display-text');
  const dateInput = document.getElementById('date-input');
  const gotoTodayBtn = document.getElementById('goto-today-btn');

  dateInput.value = selectedDateKey;
  dateText.textContent = formatFullDate(selectedDateKey);

  const yesterday = shiftDateKey(todayKey, -1);
  if (selectedDateKey === todayKey) {
    relBadge.textContent = 'Bugün';
    gotoTodayBtn.hidden = true;
  } else if (selectedDateKey === yesterday) {
    relBadge.textContent = 'Dün';
    gotoTodayBtn.hidden = false;
  } else {
    relBadge.textContent = selectedDateKey.slice(0, 4);
    gotoTodayBtn.hidden = false;
  }

  // Stats for selected date & previous date
  const stats = computeDayStats(state, selectedDateKey);
  const prevStats = computeDayStats(state, shiftDateKey(selectedDateKey, -1));
  const netDelta = calcDelta(stats.netProfit, prevStats.netProfit);

  document.getElementById('today-gross').textContent = formatTL(stats.grossIncome);
  document.getElementById('today-packages').textContent = String(stats.totalPackages);
  document.getElementById('today-shop-rev').textContent = formatTL(stats.shopRevenue);
  document.getElementById('today-tips').textContent = formatTL(stats.tips);
  document.getElementById('today-expenses').textContent = formatTL(stats.totalExpenses);
  document.getElementById('today-net').textContent = formatTL(stats.netProfit);

  const vsYesterdayEl = document.getElementById('today-vs-yesterday');
  if (stats.hasActivity || prevStats.hasActivity) {
    setDeltaPill(vsYesterdayEl, netDelta, 'Önceki günle aynı');
    vsYesterdayEl.textContent = `Önceki güne göre: ${vsYesterdayEl.textContent}`;
  } else {
    vsYesterdayEl.classList.remove('is-up', 'is-down');
    vsYesterdayEl.textContent = 'Henüz kayıt girilmedi';
  }

  const unpaidNote = document.getElementById('today-unpaid-note');
  if (stats.shopRevenue > 0) {
    unpaidNote.textContent = stats.unpaidAmount > 0
      ? `Alınacak kalan: ${formatTL(stats.unpaidAmount)}`
      : 'Tüm dükkanlar tahsil edildi ✓';
  } else {
    unpaidNote.textContent = '';
  }

  // Welcome state vs active shops
  const activeShops = state.shops.filter((s) => !s.archived);
  const welcomeCard = document.getElementById('empty-shops-welcome');
  const shopsSection = document.getElementById('daily-shops-section');
  const secondaryGrid = document.getElementById('daily-secondary-grid');

  if (activeShops.length === 0 && stats.perShop.length === 0) {
    welcomeCard.hidden = false;
    shopsSection.hidden = true;
    secondaryGrid.hidden = true;
    return;
  }

  welcomeCard.hidden = true;
  shopsSection.hidden = false;
  secondaryGrid.hidden = false;

  // Render shop counter cards
  const dayData = state.days[selectedDateKey];
  const shopListEl = document.getElementById('daily-shop-list');

  shopListEl.innerHTML = activeShops.map((shop) => {
    const entry = dayData?.deliveries?.[shop.id];
    const count = entry?.count || 0;
    const unitPrice = entry ? entry.unitPrice : shop.pricePerPackage;
    const baseFee = entry ? entry.baseFee : shop.dailyBaseFee;
    const baseFeeApplied = Boolean(entry?.baseFeeApplied);
    const paid = Boolean(entry?.paid);
    const earned = count * unitPrice + (baseFeeApplied ? baseFee : 0);

    return `
      <article class="shop-counter-card ${paid && earned > 0 ? 'is-paid' : ''}" style="--shop-color: ${escapeHtml(shop.color)}" data-shop-id="${escapeHtml(shop.id)}">
        <div class="shop-counter-top">
          <div>
            <div class="shop-counter-name">
              <span class="color-dot"></span>
              <span>${escapeHtml(shop.name)}</span>
            </div>
            <div class="shop-counter-meta">
              ${formatTL(unitPrice)} / paket${shop.dailyBaseFee > 0 ? ` • +${formatTL(baseFee)} sabit` : ''}${shop.paymentNote ? ` • ${escapeHtml(shop.paymentNote)}` : ''}
            </div>
          </div>
          <div class="shop-counter-earned">
            <span class="shop-earned-amount tabular">${formatTL(earned)}</span>
            <span class="shop-earned-sub">${paid && earned > 0 ? 'Tahsil edildi ✓' : 'Gün sonu alacak'}</span>
          </div>
        </div>

        <div class="stepper-bar">
          <button type="button" class="step-btn" data-action="dec" data-shop-id="${escapeHtml(shop.id)}" aria-label="${escapeHtml(shop.name)} 1 paket azalt">−</button>
          <button type="button" class="step-count-btn tabular" data-action="edit-count" data-shop-id="${escapeHtml(shop.id)}" title="Paket sayısını elle yaz">${count}</button>
          <button type="button" class="step-btn step-btn-plus" data-action="inc1" data-shop-id="${escapeHtml(shop.id)}">+1 Paket</button>
          <button type="button" class="step-btn step-btn-plus5" data-action="inc5" data-shop-id="${escapeHtml(shop.id)}">+5</button>
        </div>

        <div class="shop-counter-footer">
          ${shop.dailyBaseFee > 0 || baseFee > 0 ? `
            <label class="toggle-chip ${baseFeeApplied ? 'is-checked' : ''}">
              <input type="checkbox" data-action="toggle-base" data-shop-id="${escapeHtml(shop.id)}" ${baseFeeApplied ? 'checked' : ''}>
              <span>Sabit (${formatTL(baseFee || shop.dailyBaseFee)})</span>
            </label>
          ` : `<span class="muted-small">${count > 0 ? `${count} × ${formatTL(unitPrice)}` : 'Bugün henüz paket yok'}</span>`}

          <label class="toggle-chip ${paid ? 'is-checked' : ''}">
            <input type="checkbox" data-action="toggle-paid" data-shop-id="${escapeHtml(shop.id)}" ${paid ? 'checked' : ''} ${earned === 0 ? 'disabled' : ''}>
            <span>Tahsil Edildi</span>
          </label>
        </div>
      </article>
    `;
  }).join('');

  // Render tips & expenses
  document.getElementById('tip-row-amount').textContent = formatTL(stats.tips);
  const expListEl = document.getElementById('daily-expense-list');
  if (stats.expenses.length === 0) {
    expListEl.innerHTML = '<div class="empty-mini">Bugün masraf eklenmedi. Yakıt veya yemek harcaman varsa "+ Masraf" ile ekle.</div>';
  } else {
    expListEl.innerHTML = stats.expenses.map((exp) => {
      const meta = expenseCategoryMap.get(exp.category) || { icon: '📦', label: 'Masraf' };
      return `
        <div class="expense-item">
          <div class="expense-left">
            <span class="cat-badge">${meta.icon}</span>
            <div>
              <div class="expense-title">${escapeHtml(exp.label || meta.label)}</div>
              <span class="muted-small">${escapeHtml(meta.label)}</span>
            </div>
          </div>
          <div class="expense-right">
            <strong class="tabular text-danger">−${formatTL(exp.amount)}</strong>
            <button type="button" class="btn-icon" data-action="delete-exp" data-exp-id="${escapeHtml(exp.id)}" aria-label="Masrafı sil">✕</button>
          </div>
        </div>
      `;
    }).join('');
  }

  // Render End-of-Day Breakdown Receipt
  const eodEl = document.getElementById('eod-breakdown');
  if (stats.perShop.length === 0 && stats.tips === 0 && stats.totalExpenses === 0) {
    eodEl.innerHTML = '<div class="empty-mini">Bugün paket girdikçe dükkan bazlı gün sonu hesap fişin burada oluşur.</div>';
  } else {
    const shopLines = stats.perShop.map((s) => `
      <div class="eod-line">
        <div class="eod-line-left">
          <span class="color-dot" style="background:${escapeHtml(s.color)}"></span>
          <div>
            <strong>${escapeHtml(s.shopName)}</strong>
            <span class="muted-small">${s.count} paket × ${formatTL(s.unitPrice)}${s.baseFeeApplied ? ` + ${formatTL(s.baseFee)} sabit` : ''}</span>
          </div>
        </div>
        <div style="text-align:right">
          <strong class="tabular">${formatTL(s.total)}</strong>
          <div><span class="eod-status ${s.paid ? 'is-paid' : ''}">${s.paid ? 'Alındı' : 'Bekliyor'}</span></div>
        </div>
      </div>
    `).join('');

    eodEl.innerHTML = `
      ${shopLines}
      <div class="eod-total-box">
        <div class="eod-total-row">
          <span>Dükkan Alacağı (${stats.totalPackages} paket)</span>
          <strong class="tabular">${formatTL(stats.shopRevenue)}</strong>
        </div>
        ${stats.tips > 0 ? `
          <div class="eod-total-row">
            <span>Bahşiş</span>
            <strong class="tabular">+${formatTL(stats.tips)}</strong>
          </div>
        ` : ''}
        ${stats.totalExpenses > 0 ? `
          <div class="eod-total-row">
            <span>Günlük Masraflar</span>
            <strong class="tabular text-danger">−${formatTL(stats.totalExpenses)}</strong>
          </div>
        ` : ''}
        <div class="eod-total-row is-grand">
          <span>Günlük Net Kâr</span>
          <span class="tabular ${stats.netProfit >= 0 ? 'text-success' : 'text-danger'}">${formatTL(stats.netProfit)}</span>
        </div>
        ${stats.unpaidAmount > 0 ? `
          <div class="eod-total-row" style="color:var(--amber);font-weight:700;">
            <span>Tahsil Edilecek Kalan</span>
            <span class="tabular">${formatTL(stats.unpaidAmount)}</span>
          </div>
        ` : ''}
      </div>
    `;
  }

  const noteInput = document.getElementById('day-note-input');
  if (document.activeElement !== noteInput) {
    noteInput.value = stats.note || '';
  }
}

function renderAnalyticsView() {
  const summary = computeAnalyticsSummary(state, selectedMonthKey, selectedDateKey);
  const { currentMonth, prevMonth, monthDelta, todayStats, yesterdayStats, dayDelta, thisWeek, prevWeek, weekDelta } = summary;

  document.getElementById('analytics-month-label').textContent = currentMonth.label;

  // Monthly Profit Hero
  const monthNetEl = document.getElementById('an-month-net');
  monthNetEl.textContent = formatTL(currentMonth.netProfit);
  monthNetEl.classList.toggle('is-negative', currentMonth.netProfit < 0);

  const cmpLine = document.getElementById('an-month-compare-line');
  const prevLabel = prevMonth.shortLabel;
  if (currentMonth.workedDays === 0 && prevMonth.workedDays === 0) {
    cmpLine.innerHTML = '<span>Karşılaştırma için paket ve gider verisi ekle.</span>';
  } else {
    const dirClass = monthDelta.direction === 'up' ? 'is-up' : monthDelta.direction === 'down' ? 'is-down' : '';
    const arrow = monthDelta.direction === 'up' ? '▲' : monthDelta.direction === 'down' ? '▼' : '•';
    const fixedNote = currentMonth.fixedCosts > 0 ? ` • Sabit gider (${formatTL(currentMonth.fixedCosts)}) düşüldü` : '';
    cmpLine.innerHTML = `
      <span class="delta-pill ${dirClass}">${arrow} ${formatSignedTL(monthDelta.diff)} (${formatPct(monthDelta.pct)})</span>
      <span>${escapeHtml(prevLabel)} ayına göre (${formatTL(prevMonth.netProfit)})${fixedNote}</span>
    `;
  }

  document.getElementById('an-month-pkgs').textContent = formatNum(currentMonth.totalPackages);
  document.getElementById('an-month-gross').textContent = formatTL(currentMonth.grossIncome);
  document.getElementById('an-month-exp').textContent = formatTL(currentMonth.totalExpenses);
  document.getElementById('an-month-days').textContent = `${currentMonth.workedDays} gün`;

  // Target Progress
  const target = state.settings.monthlyTarget || 0;
  const targetWrap = document.getElementById('an-target-wrap');
  if (target > 0) {
    targetWrap.hidden = false;
    const rawPct = Math.round((currentMonth.netProfit / target) * 100);
    const clampedPct = Math.max(0, Math.min(100, rawPct));
    document.getElementById('an-target-goal').textContent = formatTL(target);
    document.getElementById('an-target-pct').textContent = `%${Math.max(0, rawPct)}`;
    document.getElementById('an-target-fill').style.width = `${clampedPct}%`;
    document.getElementById('an-target-bar-role').setAttribute('aria-valuenow', String(clampedPct));
  } else {
    targetWrap.hidden = true;
  }

  // 3-Way Comparison Strip
  document.getElementById('cmp-day-val').textContent = formatTL(todayStats.netProfit);
  document.getElementById('cmp-day-sub').textContent = `Önceki gün: ${formatTL(yesterdayStats.netProfit)} (${yesterdayStats.totalPackages} paket)`;
  setDeltaPill(document.getElementById('cmp-day-pill'), dayDelta, '—');

  document.getElementById('cmp-week-val').textContent = formatTL(thisWeek.netProfit);
  document.getElementById('cmp-week-sub').textContent = `Geçen hafta: ${formatTL(prevWeek.netProfit)} (${prevWeek.totalPackages} paket)`;
  setDeltaPill(document.getElementById('cmp-week-pill'), weekDelta, '—');

  document.getElementById('cmp-month-val').textContent = formatTL(currentMonth.netProfit);
  document.getElementById('cmp-month-sub').textContent = `${prevMonth.label}: ${formatTL(prevMonth.netProfit)} (${prevMonth.totalPackages} paket)`;
  setDeltaPill(document.getElementById('cmp-month-pill'), monthDelta, '—');

  // KPIs
  document.getElementById('kpi-avg-day-profit').textContent = formatTL(currentMonth.avgDailyProfit);
  document.getElementById('kpi-avg-day-pkgs').textContent = `${formatNum(currentMonth.avgDailyPackages)} paket`;
  document.getElementById('kpi-net-per-pkg').textContent = formatTL(currentMonth.avgProfitPerPackage);
  document.getElementById('kpi-best-day').textContent = currentMonth.bestDay
    ? `${formatShortDate(currentMonth.bestDay.dateKey)} (${formatTL(currentMonth.bestDay.netProfit)})`
    : '—';

  // Chart & Period Comparison List
  const chartStage = document.getElementById('chart-stage');
  const chartLegend = document.getElementById('chart-legend');
  const chartTitle = document.getElementById('chart-title');
  const chartSubtitle = document.getElementById('chart-subtitle');
  const listTitle = document.getElementById('period-table-title');
  const listEl = document.getElementById('period-comparison-list');

  document.querySelectorAll('[data-chart-mode]').forEach((btn) => {
    const active = btn.dataset.chartMode === chartMode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  if (chartMode === 'daily') {
    chartTitle.textContent = `${currentMonth.label} — Günlere Göre Net Kâr`;
    chartSubtitle.textContent = 'Bir güne dokunarak o günün paket detaylarına gidebilirsin';
    listTitle.textContent = 'Çalışılan Günler (Ortalamaya Göre Kıyas)';
    renderDailyChart(
      chartStage,
      chartLegend,
      currentMonth.dailySeries,
      currentMonth.avgDailyProfit,
      selectedDateKey,
      (dateKey) => {
        selectedDateKey = dateKey;
        switchTab('today');
        showToast(`${formatShortDate(dateKey)} günü açıldı`);
      }
    );

    const activeDays = currentMonth.dailySeries.filter((d) => d.hasActivity).reverse();
    if (activeDays.length === 0) {
      listEl.innerHTML = '<div class="empty-mini">Bu ayda kayıtlı gün bulunamadı.</div>';
    } else {
      listEl.innerHTML = activeDays.map((d) => {
        const vsAvg = calcDelta(d.netProfit, currentMonth.avgDailyProfit);
        const dirClass = vsAvg.direction === 'up' ? 'is-up' : vsAvg.direction === 'down' ? 'is-down' : '';
        return `
          <button type="button" class="period-row is-clickable ${d.dateKey === selectedDateKey ? 'is-highlight' : ''}" data-jump-day="${d.dateKey}">
            <div class="period-row-main">
              <span class="period-row-title">${escapeHtml(formatFullDate(d.dateKey))}</span>
              <span class="period-row-sub">${d.totalPackages} paket • Brüt ${formatTL(d.grossIncome)} • Gider ${formatTL(d.totalExpenses)}</span>
            </div>
            <div class="period-row-right">
              <strong class="tabular ${d.netProfit >= 0 ? 'text-success' : 'text-danger'}">${formatTL(d.netProfit)}</strong>
              <span class="delta-pill ${dirClass}">Ort: ${formatPct(vsAvg.pct)}</span>
            </div>
          </button>
        `;
      }).join('');
    }
  } else if (chartMode === 'weekly') {
    chartTitle.textContent = 'Son 8 Hafta — Haftalık Kâr Karşılaştırması';
    chartSubtitle.textContent = 'Pazartesi – Pazar dönemleri, bir önceki haftayla kıyaslanır';
    listTitle.textContent = 'Haftalık Kâr Tablosu';
    renderWeeklyChart(chartStage, chartLegend, summary.weeklySeries);

    const weeksRev = [...summary.weeklySeries].reverse().filter((w) => w.workedDays > 0);
    if (weeksRev.length === 0) {
      listEl.innerHTML = '<div class="empty-mini">Henüz haftalık veri yok.</div>';
    } else {
      listEl.innerHTML = weeksRev.map((w, i) => {
        const dirClass = w.delta?.direction === 'up' ? 'is-up' : w.delta?.direction === 'down' ? 'is-down' : '';
        const deltaText = w.delta ? `${formatSignedTL(w.delta.diff)} (${formatPct(w.delta.pct)})` : 'İlk dönem';
        return `
          <div class="period-row ${i === 0 ? 'is-highlight' : ''}">
            <div class="period-row-main">
              <span class="period-row-title">${escapeHtml(w.label)}${i === 0 ? ' (Son Hafta)' : ''}</span>
              <span class="period-row-sub">${w.totalPackages} paket • ${w.workedDays} gün • Brüt ${formatTL(w.grossIncome)} • Gider ${formatTL(w.totalExpenses)}</span>
            </div>
            <div class="period-row-right">
              <strong class="tabular ${w.netProfit >= 0 ? 'text-success' : 'text-danger'}">${formatTL(w.netProfit)}</strong>
              <span class="delta-pill ${dirClass}">${escapeHtml(deltaText)}</span>
            </div>
          </div>
        `;
      }).join('');
    }
  } else {
    chartTitle.textContent = 'Son 6 Ay — Aylık Kâr & Gider Trendi';
    chartSubtitle.textContent = 'Bir aya dokunarak o ayın detaylı raporuna geçebilirsin';
    listTitle.textContent = 'Aylık Karşılaştırma Tablosu (Bir Önceki Aya Göre)';
    renderMonthlyChart(chartStage, chartLegend, summary.monthlySeries, selectedMonthKey, (mk) => {
      selectedMonthKey = mk;
      renderAnalyticsView();
    });

    const monthsRev = [...summary.monthlySeries].reverse();
    listEl.innerHTML = monthsRev.map((m) => {
      const dirClass = m.delta?.direction === 'up' ? 'is-up' : m.delta?.direction === 'down' ? 'is-down' : '';
      const deltaText = m.delta && (m.workedDays > 0 || m.delta.diff !== 0)
        ? `${formatSignedTL(m.delta.diff)} (${formatPct(m.delta.pct)})`
        : '—';
      return `
        <button type="button" class="period-row is-clickable ${m.monthKey === selectedMonthKey ? 'is-highlight' : ''}" data-jump-month="${m.monthKey}">
          <div class="period-row-main">
            <span class="period-row-title">${escapeHtml(m.label)}</span>
            <span class="period-row-sub">${m.totalPackages} paket • ${m.workedDays} gün • Brüt ${formatTL(m.grossIncome)} • Gider ${formatTL(m.totalExpenses)}</span>
          </div>
          <div class="period-row-right">
            <strong class="tabular ${m.netProfit >= 0 ? 'text-success' : 'text-danger'}">${formatTL(m.netProfit)}</strong>
            <span class="delta-pill ${dirClass}">${escapeHtml(deltaText)}</span>
          </div>
        </button>
      `;
    }).join('');
  }

  // Shop breakdown
  const shopBrEl = document.getElementById('an-shop-breakdown');
  if (currentMonth.shopBreakdown.length === 0) {
    shopBrEl.innerHTML = '<div class="empty-mini">Seçili ayda dükkan kazancı yok.</div>';
  } else {
    shopBrEl.innerHTML = currentMonth.shopBreakdown.map((s) => `
      <div class="breakdown-item">
        <div class="breakdown-top">
          <span class="breakdown-name">
            <span class="color-dot" style="background:${escapeHtml(s.color)}"></span>
            <span>${escapeHtml(s.shopName)}</span>
          </span>
          <span class="tabular"><strong>${formatTL(s.revenue)}</strong> <span class="muted-small" style="display:inline">(${s.packages} pkt • %${Math.round(s.share)})</span></span>
        </div>
        <div class="breakdown-bar-bg">
          <div class="breakdown-bar-fill" style="width:${Math.max(3, s.share).toFixed(1)}%;background:${escapeHtml(s.color)}"></div>
        </div>
      </div>
    `).join('');
  }

  // Expense breakdown
  const expBrEl = document.getElementById('an-expense-breakdown');
  if (currentMonth.expenseBreakdown.length === 0) {
    expBrEl.innerHTML = '<div class="empty-mini">Seçili ayda kayıtlı masraf yok.</div>';
  } else {
    expBrEl.innerHTML = currentMonth.expenseBreakdown.map((e) => `
      <div class="breakdown-item">
        <div class="breakdown-top">
          <span class="breakdown-name">
            <span>${e.icon}</span>
            <span>${escapeHtml(e.label)}</span>
          </span>
          <span class="tabular"><strong>${formatTL(e.amount)}</strong> <span class="muted-small" style="display:inline">(%${Math.round(e.share)})</span></span>
        </div>
        <div class="breakdown-bar-bg">
          <div class="breakdown-bar-fill" style="width:${Math.max(3, e.share).toFixed(1)}%;background:${escapeHtml(e.color)}"></div>
        </div>
      </div>
    `).join('');
  }
}

function renderShopsManageView() {
  const listEl = document.getElementById('shops-manage-list');
  if (state.shops.length === 0) {
    listEl.innerHTML = `
      <div class="welcome-card" style="grid-column: 1 / -1;">
        <div class="welcome-icon" aria-hidden="true">🏪</div>
        <h2>Henüz Dükkan Eklemedin</h2>
        <p>Çalıştığın restoran, market veya paket servis dükkanlarını ekleyip her biri için paket başı ücreti tanımla.</p>
        <button type="button" class="btn btn-primary" data-action="open-new-shop">+ İlk Dükkanını Ekle</button>
      </div>
    `;
    return;
  }

  // Sort active first, archived last
  const sorted = [...state.shops].sort((a, b) => Number(a.archived) - Number(b.archived));
  listEl.innerHTML = sorted.map((shop) => `
    <article class="shop-manage-card ${shop.archived ? 'is-archived' : ''}" style="--shop-color:${escapeHtml(shop.color)}">
      <div class="shop-manage-head">
        <div>
          <div class="shop-counter-name">
            <span class="color-dot"></span>
            <span>${escapeHtml(shop.name)}</span>
            ${shop.archived ? '<span class="date-badge" style="background:var(--surface-2);color:var(--text-muted)">Arşiv</span>' : ''}
          </div>
          <div class="shop-counter-meta">
            ${shop.dailyBaseFee > 0 ? `Günlük Sabit: ${formatTL(shop.dailyBaseFee)} • ` : ''}${shop.paymentNote ? escapeHtml(shop.paymentNote) : 'Ödeme notu yok'}
          </div>
        </div>
        <span class="shop-price-pill tabular">${formatTL(shop.pricePerPackage)}/pkt</span>
      </div>
      <div class="shop-manage-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-action="edit-shop" data-shop-id="${escapeHtml(shop.id)}">Düzenle</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-archive-shop" data-shop-id="${escapeHtml(shop.id)}">${shop.archived ? 'Aktif Et' : 'Arşivle'}</button>
        <button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete-shop" data-shop-id="${escapeHtml(shop.id)}">Sil</button>
      </div>
    </article>
  `).join('');
}

function renderSettingsView() {
  document.getElementById('set-courier-name').value = state.settings.courierName || '';
  document.getElementById('set-monthly-target').value = state.settings.monthlyTarget ?? 45000;
  document.getElementById('set-fixed-costs').value = state.settings.monthlyFixedCosts ?? 0;
  document.getElementById('set-include-fixed').checked = state.settings.includeFixedInProfit !== false;
}

function renderAll() {
  renderBrandSubtitle();
  if (activeTab === 'today') renderTodayView();
  if (activeTab === 'analytics') renderAnalyticsView();
  if (activeTab === 'shops') renderShopsManageView();
  if (activeTab === 'settings') renderSettingsView();
}

// ============================================================================
// Mutations (Deliveries, Shops, Expenses, Tips)
// ============================================================================
function adjustPackages(shopId, delta) {
  const shop = state.shops.find((s) => s.id === shopId);
  if (!shop) return;

  const day = ensureDay(state, selectedDateKey);
  const existing = day.deliveries[shopId] || {
    count: 0,
    unitPrice: shop.pricePerPackage,
    baseFee: shop.dailyBaseFee,
    baseFeeApplied: false,
    paid: false,
    shopNameSnapshot: shop.name
  };

  const nextCount = Math.max(0, existing.count + delta);
  existing.count = nextCount;
  existing.shopNameSnapshot = shop.name;

  // Automatically enable daily base fee when first package is logged for a shop with base fee
  if (delta > 0 && nextCount > 0 && existing.baseFee > 0 && !day.deliveries[shopId]) {
    existing.baseFeeApplied = true;
  }

  if (nextCount === 0 && !existing.baseFeeApplied) {
    delete day.deliveries[shopId];
  } else {
    day.deliveries[shopId] = existing;
  }

  persist();
  renderTodayView();
}

function toggleBaseFee(shopId, applied) {
  const shop = state.shops.find((s) => s.id === shopId);
  if (!shop) return;
  const day = ensureDay(state, selectedDateKey);
  const existing = day.deliveries[shopId] || {
    count: 0,
    unitPrice: shop.pricePerPackage,
    baseFee: shop.dailyBaseFee,
    baseFeeApplied: false,
    paid: false,
    shopNameSnapshot: shop.name
  };
  existing.baseFee = existing.baseFee || shop.dailyBaseFee;
  existing.baseFeeApplied = applied;
  if (existing.count === 0 && !existing.baseFeeApplied) {
    delete day.deliveries[shopId];
  } else {
    day.deliveries[shopId] = existing;
  }
  persist();
  renderTodayView();
}

function togglePaid(shopId, paid) {
  const day = state.days[selectedDateKey];
  if (!day?.deliveries?.[shopId]) return;
  day.deliveries[shopId].paid = paid;
  persist();
  renderTodayView();
}

// ============================================================================
// Dialog Openers & Form Handlers
// ============================================================================
function renderColorSwatches() {
  const wrap = document.getElementById('shop-color-swatches');
  wrap.innerHTML = SHOP_COLORS.map((c) => `
    <button type="button" class="swatch-btn" role="radio"
      style="background:${c.hex}"
      data-color="${c.hex}"
      aria-label="${c.name}"
      aria-checked="${c.hex === selectedShopColor ? 'true' : 'false'}">
    </button>
  `).join('');
}

function openShopDialog(shopId = null) {
  const dialog = document.getElementById('shop-dialog');
  const form = document.getElementById('shop-form');
  form.reset();

  const shop = shopId ? state.shops.find((s) => s.id === shopId) : null;
  document.getElementById('shop-dialog-title').textContent = shop ? 'Dükkanı Düzenle' : 'Yeni Dükkan Ekle';
  document.getElementById('shop-submit-btn').textContent = shop ? 'Değişiklikleri Kaydet' : 'Dükkanı Kaydet';
  document.getElementById('shop-id').value = shop ? shop.id : '';
  document.getElementById('shop-name').value = shop ? shop.name : '';
  document.getElementById('shop-price').value = shop ? shop.pricePerPackage : '';
  document.getElementById('shop-base-fee').value = shop ? shop.dailyBaseFee : 0;
  document.getElementById('shop-payment-note').value = shop ? shop.paymentNote : '';
  selectedShopColor = shop ? shop.color : SHOP_COLORS[state.shops.length % SHOP_COLORS.length].hex;
  renderColorSwatches();

  dialog.showModal();
}

function openDirectPkgDialog(shopId) {
  const shop = state.shops.find((s) => s.id === shopId);
  if (!shop) return;
  const entry = state.days[selectedDateKey]?.deliveries?.[shopId];
  document.getElementById('pkg-shop-id').value = shopId;
  document.getElementById('pkg-dialog-title').textContent = `${shop.name} — Paket Düzenle`;
  document.getElementById('pkg-count-input').value = entry?.count ?? 0;
  document.getElementById('pkg-price-input').value = entry ? entry.unitPrice : shop.pricePerPackage;
  document.getElementById('pkg-dialog').showModal();
}

function openExpenseDialog() {
  const form = document.getElementById('expense-form');
  form.reset();
  document.getElementById('expense-dialog').showModal();
}

function openTipDialog() {
  const day = state.days[selectedDateKey];
  document.getElementById('tip-amount').value = day?.tips || 0;
  document.getElementById('tip-dialog').showModal();
}

async function copyEndOfDaySummary() {
  const stats = computeDayStats(state, selectedDateKey);
  if (!stats.hasActivity) {
    showToast('Kopyalanacak günlük kayıt bulunmuyor.');
    return;
  }

  const lines = [
    `📦 KuryeKasa Gün Sonu Özeti (${formatFullDate(selectedDateKey)})`,
    '────────────────────────'
  ];
  for (const s of stats.perShop) {
    const baseStr = s.baseFeeApplied ? ` + ${formatTL(s.baseFee)} sabit` : '';
    const statusStr = s.paid ? ' [Alındı]' : ' [Bekliyor]';
    lines.push(`• ${s.shopName}: ${s.count} paket × ${formatTL(s.unitPrice)}${baseStr} = ${formatTL(s.total)}${statusStr}`);
  }
  lines.push('────────────────────────');
  lines.push(`Toplam Paket: ${stats.totalPackages}`);
  lines.push(`Dükkan Alacağı: ${formatTL(stats.shopRevenue)}`);
  if (stats.tips > 0) lines.push(`Bahşiş: ${formatTL(stats.tips)}`);
  if (stats.totalExpenses > 0) lines.push(`Günlük Masraf: −${formatTL(stats.totalExpenses)}`);
  lines.push(`Net Kâr: ${formatTL(stats.netProfit)}`);
  if (stats.unpaidAmount > 0) lines.push(`Kalan Alacak: ${formatTL(stats.unpaidAmount)}`);

  const text = lines.join('\n');
  try {
    await navigator.clipboard.writeText(text);
    showToast('Gün sonu özeti panoya kopyalandı!');
  } catch {
    showToast('Kopyalama desteklenmedi, ekran görüntüsü alabilirsin.');
  }
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ============================================================================
// Event Wiring
// ============================================================================
function bindEvents() {
  // Tabs
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Generic close buttons inside dialogs
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dlg = document.getElementById(btn.dataset.closeDialog);
      dlg?.close();
    });
  });

  // Date navigation (Today tab)
  document.getElementById('prev-day-btn').addEventListener('click', () => {
    selectedDateKey = shiftDateKey(selectedDateKey, -1);
    selectedMonthKey = toMonthKey(selectedDateKey);
    renderTodayView();
  });
  document.getElementById('next-day-btn').addEventListener('click', () => {
    selectedDateKey = shiftDateKey(selectedDateKey, 1);
    selectedMonthKey = toMonthKey(selectedDateKey);
    renderTodayView();
  });
  document.getElementById('goto-today-btn').addEventListener('click', () => {
    selectedDateKey = todayKey;
    selectedMonthKey = toMonthKey(todayKey);
    renderTodayView();
  });
  document.getElementById('date-display-btn').addEventListener('click', () => {
    const inp = document.getElementById('date-input');
    if (typeof inp.showPicker === 'function') inp.showPicker();
    else inp.focus();
  });
  document.getElementById('date-input').addEventListener('change', (e) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) {
      selectedDateKey = e.target.value;
      selectedMonthKey = toMonthKey(selectedDateKey);
      renderTodayView();
    }
  });

  // Welcome buttons
  document.getElementById('welcome-add-shop-btn').addEventListener('click', () => openShopDialog());
  document.getElementById('welcome-load-demo-btn').addEventListener('click', () => {
    state = generateDemoState(todayKey);
    persist();
    selectedDateKey = todayKey;
    selectedMonthKey = toMonthKey(todayKey);
    renderAll();
    showToast('3 aylık örnek esnaf kurye verisi yüklendi!');
  });

  // Quick add shop / expense / tip / EOD copy
  document.getElementById('quick-add-shop-btn').addEventListener('click', () => openShopDialog());
  document.getElementById('shops-add-btn').addEventListener('click', () => openShopDialog());
  document.getElementById('add-expense-btn').addEventListener('click', openExpenseDialog);
  document.getElementById('edit-tip-btn').addEventListener('click', openTipDialog);
  document.getElementById('tip-inline-edit-btn').addEventListener('click', openTipDialog);
  document.getElementById('copy-eod-btn').addEventListener('click', copyEndOfDaySummary);

  // Day note autosave
  document.getElementById('day-note-input').addEventListener('input', (e) => {
    const day = ensureDay(state, selectedDateKey);
    day.note = e.target.value;
    persist();
  });

  // Delegated clicks on daily shop list
  document.getElementById('daily-shop-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, shopId } = btn.dataset;
    if (action === 'dec') adjustPackages(shopId, -1);
    else if (action === 'inc1') adjustPackages(shopId, 1);
    else if (action === 'inc5') adjustPackages(shopId, 5);
    else if (action === 'edit-count') openDirectPkgDialog(shopId);
  });

  document.getElementById('daily-shop-list').addEventListener('change', (e) => {
    const input = e.target.closest('input[data-action]');
    if (!input) return;
    const { action, shopId } = input.dataset;
    if (action === 'toggle-base') toggleBaseFee(shopId, input.checked);
    else if (action === 'toggle-paid') togglePaid(shopId, input.checked);
  });

  // Delete expense
  document.getElementById('daily-expense-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="delete-exp"]');
    if (!btn) return;
    const expId = btn.dataset.expId;
    const day = state.days[selectedDateKey];
    if (!day) return;
    day.expenses = day.expenses.filter((x) => x.id !== expId);
    persist();
    renderTodayView();
    showToast('Masraf silindi.');
  });

  // Shop color swatches
  document.getElementById('shop-color-swatches').addEventListener('click', (e) => {
    const btn = e.target.closest('.swatch-btn');
    if (!btn) return;
    selectedShopColor = btn.dataset.color;
    renderColorSwatches();
  });

  // Shop form submit
  document.getElementById('shop-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    if (!form.reportValidity()) return;

    const id = document.getElementById('shop-id').value;
    const name = document.getElementById('shop-name').value.trim();
    const pricePerPackage = Math.max(0, Number(document.getElementById('shop-price').value));
    const dailyBaseFee = Math.max(0, Number(document.getElementById('shop-base-fee').value) || 0);
    const paymentNote = document.getElementById('shop-payment-note').value.trim();

    if (id) {
      const shop = state.shops.find((s) => s.id === id);
      if (shop) {
        shop.name = name;
        shop.pricePerPackage = pricePerPackage;
        shop.dailyBaseFee = dailyBaseFee;
        shop.paymentNote = paymentNote;
        shop.color = selectedShopColor;
        showToast(`${name} güncellendi.`);
      }
    } else {
      state.shops.push({
        id: uid('shop'),
        name,
        pricePerPackage,
        dailyBaseFee,
        paymentNote,
        color: selectedShopColor,
        archived: false,
        createdAt: todayKey
      });
      showToast(`${name} eklendi!`);
    }

    persist();
    document.getElementById('shop-dialog').close();
    renderAll();
  });

  // Direct package count modal submit
  document.getElementById('pkg-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!e.target.reportValidity()) return;
    const shopId = document.getElementById('pkg-shop-id').value;
    const shop = state.shops.find((s) => s.id === shopId);
    if (!shop) return;

    const count = Math.max(0, Math.round(Number(document.getElementById('pkg-count-input').value) || 0));
    const unitPrice = Math.max(0, Number(document.getElementById('pkg-price-input').value) || 0);

    const day = ensureDay(state, selectedDateKey);
    const existing = day.deliveries[shopId] || {
      count: 0,
      unitPrice: shop.pricePerPackage,
      baseFee: shop.dailyBaseFee,
      baseFeeApplied: count > 0 && shop.dailyBaseFee > 0,
      paid: false,
      shopNameSnapshot: shop.name
    };
    existing.count = count;
    existing.unitPrice = unitPrice;
    existing.shopNameSnapshot = shop.name;

    if (count === 0 && !existing.baseFeeApplied) {
      delete day.deliveries[shopId];
    } else {
      day.deliveries[shopId] = existing;
    }

    persist();
    document.getElementById('pkg-dialog').close();
    renderTodayView();
    showToast('Paket bilgisi güncellendi.');
  });

  // Expense form submit
  document.getElementById('expense-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!e.target.reportValidity()) return;
    const category = document.getElementById('exp-category').value;
    const amount = Math.max(0, Number(document.getElementById('exp-amount').value));
    const label = document.getElementById('exp-label').value.trim();

    const day = ensureDay(state, selectedDateKey);
    day.expenses.push({
      id: uid('exp'),
      category,
      label,
      amount,
      createdAt: Date.now()
    });

    persist();
    document.getElementById('expense-dialog').close();
    renderTodayView();
    showToast(`${formatTL(amount)} masraf eklendi.`);
  });

  // Tip form & quick chips
  document.querySelectorAll('[data-add-tip]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const inp = document.getElementById('tip-amount');
      if (chip.dataset.setTip !== undefined) {
        inp.value = chip.dataset.setTip;
      } else {
        inp.value = (Number(inp.value) || 0) + Number(chip.dataset.addTip);
      }
    });
  });

  document.getElementById('tip-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!e.target.reportValidity()) return;
    const amount = Math.max(0, Number(document.getElementById('tip-amount').value) || 0);
    const day = ensureDay(state, selectedDateKey);
    day.tips = amount;
    persist();
    document.getElementById('tip-dialog').close();
    renderTodayView();
    showToast('Bahşiş kaydedildi.');
  });

  // Analytics month navigation & chart mode switcher
  document.getElementById('prev-month-btn').addEventListener('click', () => {
    selectedMonthKey = shiftMonthKey(selectedMonthKey, -1);
    renderAnalyticsView();
  });
  document.getElementById('next-month-btn').addEventListener('click', () => {
    selectedMonthKey = shiftMonthKey(selectedMonthKey, 1);
    renderAnalyticsView();
  });

  document.querySelectorAll('[data-chart-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartMode = btn.dataset.chartMode;
      renderAnalyticsView();
    });
  });

  document.getElementById('period-comparison-list').addEventListener('click', (e) => {
    const row = e.target.closest('[data-jump-day], [data-jump-month]');
    if (!row) return;
    if (row.dataset.jumpDay) {
      selectedDateKey = row.dataset.jumpDay;
      switchTab('today');
    } else if (row.dataset.jumpMonth) {
      selectedMonthKey = row.dataset.jumpMonth;
      renderAnalyticsView();
    }
  });

  // Shops Management tab actions
  document.getElementById('shops-manage-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, shopId } = btn.dataset;
    if (action === 'open-new-shop') {
      openShopDialog();
    } else if (action === 'edit-shop') {
      openShopDialog(shopId);
    } else if (action === 'toggle-archive-shop') {
      const shop = state.shops.find((s) => s.id === shopId);
      if (!shop) return;
      shop.archived = !shop.archived;
      persist();
      renderShopsManageView();
      showToast(shop.archived ? `${shop.name} arşivlendi.` : `${shop.name} tekrar aktif edildi.`);
    } else if (action === 'delete-shop') {
      const shop = state.shops.find((s) => s.id === shopId);
      if (!shop) return;
      openConfirm({
        title: 'Dükkanı Sil',
        message: `"${shop.name}" dükkanını silmek istediğine emin misin? Geçmiş günlere işlenmiş kazanç kayıtların korunur.`,
        confirmLabel: 'Evet, Sil',
        onConfirm: () => {
          state.shops = state.shops.filter((s) => s.id !== shopId);
          persist();
          renderAll();
          showToast(`${shop.name} silindi.`);
        }
      });
    }
  });

  // Settings form
  document.getElementById('settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!e.target.reportValidity()) return;
    state.settings.courierName = document.getElementById('set-courier-name').value.trim();
    state.settings.monthlyTarget = Math.max(0, Number(document.getElementById('set-monthly-target').value) || 0);
    state.settings.monthlyFixedCosts = Math.max(0, Number(document.getElementById('set-fixed-costs').value) || 0);
    state.settings.includeFixedInProfit = document.getElementById('set-include-fixed').checked;
    persist();
    renderBrandSubtitle();
    showToast('Ayarlar kaydedildi!');
  });

  // Exports & Imports
  document.getElementById('export-csv-btn').addEventListener('click', () => {
    const csv = buildMonthCsv(state, selectedMonthKey);
    downloadBlob(csv, `kuryekasa-${selectedMonthKey}.csv`, 'text/csv;charset=utf-8');
    showToast(`${formatMonthLabel(selectedMonthKey)} CSV raporu indirildi.`);
  });

  document.getElementById('export-json-btn').addEventListener('click', () => {
    downloadBlob(exportStateJson(state), `kuryekasa-yedek-${todayKey}.json`, 'application/json');
    showToast('Tam yedek dosyası indirildi.');
  });

  document.getElementById('import-json-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      state = normalizeState(parsed);
      persist();
      renderAll();
      showToast('Yedek başarıyla geri yüklendi!');
    } catch {
      showToast('Geçersiz yedek dosyası. Lütfen KuryeKasa JSON dosyası seçin.');
    }
  });

  document.getElementById('load-demo-btn').addEventListener('click', () => {
    openConfirm({
      title: '3 Aylık Örnek Veri Yükle',
      message: 'Mevcut verilerinin yerine 4 dükkan ve 3 aylık gerçekçi örnek kurye kayıtları yüklenecek. Devam edilsin mi?',
      confirmLabel: 'Örnek Veriyi Yükle',
      onConfirm: () => {
        state = generateDemoState(todayKey);
        persist();
        selectedDateKey = todayKey;
        selectedMonthKey = toMonthKey(todayKey);
        switchTab('analytics');
        showToast('Örnek veriler yüklendi!');
      }
    });
  });

  document.getElementById('reset-all-btn').addEventListener('click', () => {
    openConfirm({
      title: 'Tüm Verileri Temizle',
      message: 'Tüm dükkanların, paket kayıtların ve masrafların kalıcı olarak silinecek. Önce JSON yedek almanı öneririz.',
      confirmLabel: 'Hepsini Sil',
      onConfirm: () => {
        state = createEmptyState();
        persist();
        selectedDateKey = todayKey;
        selectedMonthKey = toMonthKey(todayKey);
        switchTab('today');
        showToast('Tüm veriler temizlendi.');
      }
    });
  });
}

// ============================================================================
// Bootstrap
// ============================================================================
function init() {
  initThemeControl();
  initDialogLightDismissFallback();
  initAccessibleFormValidation();
  initPwa(showToast);
  bindEvents();

  // Support PWA shortcut hashes (#today, #analytics, #shops, #settings)
  const hashTab = location.hash.replace('#', '');
  if (['today', 'analytics', 'shops', 'settings'].includes(hashTab)) {
    activeTab = hashTab;
  }
  switchTab(activeTab);
}

init();
