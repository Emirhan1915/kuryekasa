import { formatShortDate, formatTL } from './analytics.js';

function compactTL(val) {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1000000) return `${sign}${(abs / 1000000).toFixed(1).replace('.', ',')}M`;
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1).replace('.', ',')}B`;
  return `${sign}${Math.round(abs)}`;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderDailyChart(container, legendEl, dailySeries, avgDailyProfit, selectedDateKey, onSelectDay) {
  const hasAny = dailySeries.some((d) => d.hasActivity);
  if (!hasAny) {
    container.innerHTML = '<div class="empty-mini">Bu ayda henüz paket veya masraf kaydı yok.</div>';
    legendEl.innerHTML = '';
    return;
  }

  const width = Math.max(520, dailySeries.length * 22);
  const height = 225;
  const pad = { top: 24, right: 16, bottom: 34, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const vals = dailySeries.map((d) => d.netProfit);
  const maxVal = Math.max(500, ...vals, avgDailyProfit);
  const minVal = Math.min(0, ...vals);
  const span = Math.max(1, maxVal - minVal);

  const yOf = (v) => pad.top + ((maxVal - v) / span) * plotH;
  const zeroY = yOf(0);
  const step = plotW / dailySeries.length;
  const barW = Math.max(6, Math.min(14, step * 0.64));

  // Horizontal grid lines (4 levels)
  const ticks = 4;
  let gridSvg = '';
  for (let i = 0; i <= ticks; i++) {
    const val = minVal + (span * i) / ticks;
    const y = yOf(val);
    gridSvg += `
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>
      <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-subtle)" font-size="10.5" font-weight="600">${compactTL(val)}₺</text>
    `;
  }

  // Average dashed line
  let avgSvg = '';
  if (avgDailyProfit > 0) {
    const avgY = yOf(avgDailyProfit);
    avgSvg = `
      <line x1="${pad.left}" y1="${avgY.toFixed(1)}" x2="${width - pad.right}" y2="${avgY.toFixed(1)}" stroke="#f59e0b" stroke-width="1.6" stroke-dasharray="5 4"/>
      <text x="${width - pad.right}" y="${Math.max(12, avgY - 5).toFixed(1)}" text-anchor="end" fill="#f59e0b" font-size="10" font-weight="700">Ort: ${formatTL(avgDailyProfit)}</text>
    `;
  }

  let barsSvg = '';
  dailySeries.forEach((d, idx) => {
    const cx = pad.left + idx * step + step / 2;
    const x = cx - barW / 2;
    const val = d.netProfit;
    const yTop = val >= 0 ? yOf(val) : zeroY;
    const h = Math.max(d.hasActivity ? 3 : 0, Math.abs(yOf(val) - zeroY));
    const dayNum = Number(d.dateKey.slice(8, 10));
    const isSelected = d.dateKey === selectedDateKey;
    const fill = !d.hasActivity
      ? 'var(--border)'
      : val < 0
        ? '#ef4444'
        : isSelected
          ? '#f59e0b'
          : '#10b981';

    const showLabel = dayNum === 1 || dayNum % 5 === 0 || dayNum === dailySeries.length;
    const tooltip = `${formatShortDate(d.dateKey)}: Net ${formatTL(d.netProfit)} (${d.totalPackages} paket)`;

    barsSvg += `
      <g class="chart-bar-group" data-day="${d.dateKey}" tabindex="0" role="button" aria-label="${escapeXml(tooltip)}">
        <title>${escapeXml(tooltip)}</title>
        <rect x="${(cx - step / 2).toFixed(1)}" y="${pad.top}" width="${step.toFixed(1)}" height="${plotH}" fill="transparent"/>
        <rect class="bar-rect" x="${x.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3.5" fill="${fill}"/>
        ${showLabel ? `<text x="${cx.toFixed(1)}" y="${height - 10}" text-anchor="middle" fill="${isSelected ? 'var(--text)' : 'var(--text-subtle)'}" font-size="10.5" font-weight="${isSelected ? '800' : '600'}">${dayNum}</text>` : ''}
      </g>
    `;
  });

  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Günlük net kâr grafiği">
      ${gridSvg}
      <line x1="${pad.left}" y1="${zeroY.toFixed(1)}" x2="${width - pad.right}" y2="${zeroY.toFixed(1)}" stroke="var(--border-strong)" stroke-width="1.2"/>
      ${barsSvg}
      ${avgSvg}
    </svg>
  `;

  legendEl.innerHTML = `
    <span class="legend-item"><span class="legend-swatch" style="background:#10b981"></span>Günlük Net Kâr</span>
    <span class="legend-item"><span class="legend-swatch" style="background:#f59e0b"></span>Günlük Ortalama / Seçili Gün</span>
    <span class="legend-item"><span class="legend-swatch" style="background:#ef4444"></span>Zarar / Yüksek Gider</span>
  `;

  container.querySelectorAll('.chart-bar-group').forEach((g) => {
    const activate = () => onSelectDay && onSelectDay(g.dataset.day);
    g.addEventListener('click', activate);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
  });
}

export function renderWeeklyChart(container, legendEl, weeklySeries) {
  const hasAny = weeklySeries.some((w) => w.workedDays > 0);
  if (!hasAny) {
    container.innerHTML = '<div class="empty-mini">Haftalık karşılaştırma için henüz veri yok.</div>';
    legendEl.innerHTML = '';
    return;
  }

  const width = 580;
  const height = 235;
  const pad = { top: 26, right: 14, bottom: 42, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(1000, ...weeklySeries.map((w) => Math.max(w.grossIncome, w.netProfit)));
  const minVal = Math.min(0, ...weeklySeries.map((w) => w.netProfit));
  const span = Math.max(1, maxVal - minVal);
  const yOf = (v) => pad.top + ((maxVal - v) / span) * plotH;
  const zeroY = yOf(0);

  let gridSvg = '';
  for (let i = 0; i <= 4; i++) {
    const val = minVal + (span * i) / 4;
    const y = yOf(val);
    gridSvg += `
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/>
      <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-subtle)" font-size="10.5" font-weight="600">${compactTL(val)}₺</text>
    `;
  }

  const step = plotW / weeklySeries.length;
  const barW = Math.min(20, step * 0.34);

  let barsSvg = '';
  weeklySeries.forEach((w, idx) => {
    const cx = pad.left + idx * step + step / 2;
    const isLast = idx === weeklySeries.length - 1;

    const grossY = yOf(Math.max(0, w.grossIncome));
    const grossH = Math.max(w.grossIncome > 0 ? 2 : 0, zeroY - grossY);

    const netVal = w.netProfit;
    const netY = netVal >= 0 ? yOf(netVal) : zeroY;
    const netH = Math.max(w.workedDays > 0 ? 3 : 0, Math.abs(yOf(netVal) - zeroY));
    const netFill = netVal < 0 ? '#ef4444' : isLast ? '#059669' : '#10b981';

    const labelShort = formatShortDate(w.startKey);
    const tooltip = `${w.label}: Brüt ${formatTL(w.grossIncome)}, Net Kâr ${formatTL(w.netProfit)} (${w.totalPackages} paket)`;

    barsSvg += `
      <g class="chart-bar-group">
        <title>${escapeXml(tooltip)}</title>
        <rect class="bar-rect" x="${(cx - barW - 2).toFixed(1)}" y="${grossY.toFixed(1)}" width="${barW.toFixed(1)}" height="${grossH.toFixed(1)}" rx="4" fill="#94a3b8" opacity="0.45"/>
        <rect class="bar-rect" x="${(cx + 2).toFixed(1)}" y="${netY.toFixed(1)}" width="${barW.toFixed(1)}" height="${netH.toFixed(1)}" rx="4" fill="${netFill}"/>
        ${w.workedDays > 0 ? `<text x="${(cx + 2 + barW / 2).toFixed(1)}" y="${Math.max(13, netY - 5).toFixed(1)}" text-anchor="middle" fill="var(--text)" font-size="9.5" font-weight="700">${compactTL(netVal)}</text>` : ''}
        <text x="${cx.toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="${isLast ? 'var(--text)' : 'var(--text-subtle)'}" font-size="10" font-weight="${isLast ? '800' : '600'}">${escapeXml(labelShort)}</text>
      </g>
    `;
  });

  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Son 8 haftanın brüt gelir ve net kâr grafiği">
      ${gridSvg}
      <line x1="${pad.left}" y1="${zeroY.toFixed(1)}" x2="${width - pad.right}" y2="${zeroY.toFixed(1)}" stroke="var(--border-strong)" stroke-width="1.2"/>
      ${barsSvg}
    </svg>
  `;

  legendEl.innerHTML = `
    <span class="legend-item"><span class="legend-swatch" style="background:rgba(148,163,184,0.6)"></span>Haftalık Brüt Gelir</span>
    <span class="legend-item"><span class="legend-swatch" style="background:#10b981"></span>Haftalık Net Kâr</span>
    <span class="legend-item"><span class="legend-swatch" style="background:#059669"></span>Son Hafta</span>
  `;
}

export function renderMonthlyChart(container, legendEl, monthlySeries, selectedMonthKey, onSelectMonth) {
  const hasAny = monthlySeries.some((m) => m.workedDays > 0);
  if (!hasAny) {
    container.innerHTML = '<div class="empty-mini">Aylık karşılaştırma için henüz veri yok.</div>';
    legendEl.innerHTML = '';
    return;
  }

  const width = 580;
  const height = 240;
  const pad = { top: 26, right: 16, bottom: 40, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(2000, ...monthlySeries.map((m) => Math.max(m.grossIncome, m.totalExpenses, m.netProfit)));
  const minVal = Math.min(0, ...monthlySeries.map((m) => m.netProfit));
  const span = Math.max(1, maxVal - minVal);
  const yOf = (v) => pad.top + ((maxVal - v) / span) * plotH;
  const zeroY = yOf(0);

  let gridSvg = '';
  for (let i = 0; i <= 4; i++) {
    const val = minVal + (span * i) / 4;
    const y = yOf(val);
    gridSvg += `
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/>
      <text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--text-subtle)" font-size="10.5" font-weight="600">${compactTL(val)}₺</text>
    `;
  }

  const step = plotW / monthlySeries.length;
  const barW = Math.min(18, step * 0.24);

  let barsSvg = '';
  monthlySeries.forEach((m, idx) => {
    const cx = pad.left + idx * step + step / 2;
    const isSelected = m.monthKey === selectedMonthKey;

    const grossY = yOf(Math.max(0, m.grossIncome));
    const grossH = Math.max(m.grossIncome > 0 ? 2 : 0, zeroY - grossY);

    const expY = yOf(Math.max(0, m.totalExpenses));
    const expH = Math.max(m.totalExpenses > 0 ? 2 : 0, zeroY - expY);

    const netVal = m.netProfit;
    const netY = netVal >= 0 ? yOf(netVal) : zeroY;
    const netH = Math.max(m.workedDays > 0 ? 3 : 0, Math.abs(yOf(netVal) - zeroY));
    const netFill = netVal < 0 ? '#ef4444' : isSelected ? '#059669' : '#10b981';

    const tooltip = `${m.label}: Brüt ${formatTL(m.grossIncome)}, Gider ${formatTL(m.totalExpenses)}, Net Kâr ${formatTL(m.netProfit)} (${m.totalPackages} paket)`;

    barsSvg += `
      <g class="chart-bar-group" data-month="${m.monthKey}" tabindex="0" role="button" aria-label="${escapeXml(tooltip)}">
        <title>${escapeXml(tooltip)}</title>
        ${isSelected ? `<rect x="${(cx - step * 0.44).toFixed(1)}" y="${pad.top - 6}" width="${(step * 0.88).toFixed(1)}" height="${plotH + 10}" rx="10" fill="var(--accent-soft)" opacity="0.55"/>` : ''}
        <rect class="bar-rect" x="${(cx - barW * 1.6).toFixed(1)}" y="${grossY.toFixed(1)}" width="${barW.toFixed(1)}" height="${grossH.toFixed(1)}" rx="3.5" fill="#94a3b8" opacity="0.55"/>
        <rect class="bar-rect" x="${(cx - barW * 0.5).toFixed(1)}" y="${expY.toFixed(1)}" width="${barW.toFixed(1)}" height="${expH.toFixed(1)}" rx="3.5" fill="#f87171" opacity="0.78"/>
        <rect class="bar-rect" x="${(cx + barW * 0.6).toFixed(1)}" y="${netY.toFixed(1)}" width="${barW.toFixed(1)}" height="${netH.toFixed(1)}" rx="3.5" fill="${netFill}"/>
        ${m.workedDays > 0 ? `<text x="${(cx + barW * 1.1).toFixed(1)}" y="${Math.max(13, netY - 5).toFixed(1)}" text-anchor="middle" fill="var(--text)" font-size="9.5" font-weight="800">${compactTL(netVal)}</text>` : ''}
        <text x="${cx.toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="${isSelected ? 'var(--accent-text)' : 'var(--text-subtle)'}" font-size="11" font-weight="${isSelected ? '800' : '600'}">${escapeXml(m.shortLabel)}</text>
      </g>
    `;
  });

  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Son 6 ayın gelir, gider ve net kâr karşılaştırma grafiği">
      ${gridSvg}
      <line x1="${pad.left}" y1="${zeroY.toFixed(1)}" x2="${width - pad.right}" y2="${zeroY.toFixed(1)}" stroke="var(--border-strong)" stroke-width="1.2"/>
      ${barsSvg}
    </svg>
  `;

  legendEl.innerHTML = `
    <span class="legend-item"><span class="legend-swatch" style="background:#94a3b8"></span>Brüt Gelir</span>
    <span class="legend-item"><span class="legend-swatch" style="background:#f87171"></span>Toplam Gider</span>
    <span class="legend-item"><span class="legend-swatch" style="background:#10b981"></span>Aylık Net Kâr</span>
  `;

  container.querySelectorAll('.chart-bar-group').forEach((g) => {
    const activate = () => onSelectMonth && onSelectMonth(g.dataset.month);
    g.addEventListener('click', activate);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
  });
}
