import { DIMENSIONS } from './scoring.js';
import { OFFER_COLORS } from './presets.js';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getOfferColor(index) {
  return OFFER_COLORS[index % OFFER_COLORS.length];
}

function formatWan(val) {
  return `${(val / 10000).toFixed(1)}万`;
}

/**
 * 1. 六维雷达图（原生 SVG）
 */
export function renderRadarChart(evaluation) {
  const items = evaluation.offers || [];
  if (items.length === 0) {
    return '<div class="chart-empty">暂无 Offer 数据</div>';
  }

  const width = 440;
  const height = 340;
  const cx = 220;
  const cy = 158;
  const radius = 104;
  const levels = [20, 40, 60, 80, 100];
  const count = DIMENSIONS.length;

  const angleFor = (idx) => -Math.PI / 2 + (idx * 2 * Math.PI) / count;
  const pointAt = (idx, pct) => {
    const angle = angleFor(idx);
    const r = (radius * pct) / 100;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  // 同心六边形网格
  const gridPolygons = levels
    .map((lv) => {
      const pts = DIMENSIONS.map((_, i) => pointAt(i, lv).map((v) => v.toFixed(1)).join(',')).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="hsl(215 20% 88%)" stroke-width="1" />`;
    })
    .join('');

  // 放射轴与刻度标签
  const axes = DIMENSIONS.map((dim, i) => {
    const [x2, y2] = pointAt(i, 100);
    const [lx, ly] = pointAt(i, 122);
    let anchor = 'middle';
    if (lx < cx - 18) anchor = 'end';
    else if (lx > cx + 18) anchor = 'start';
    return `
      <line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="hsl(215 20% 86%)" stroke-width="1" />
      <text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anchor}" class="svg-axis-label">${escapeXml(dim.shortLabel)}</text>
    `;
  }).join('');

  const ringLabels = [40, 80, 100]
    .map((lv) => `<text x="${cx + 4}" y="${(cy - (radius * lv) / 100 + 3).toFixed(1)}" class="svg-tick-label">${lv}</text>`)
    .join('');

  // 每个 Offer 的多边形
  const polygons = items
    .map((item, idx) => {
      const color = getOfferColor(idx);
      const pts = DIMENSIONS.map((dim, dimIdx) =>
        pointAt(dimIdx, item.dimensionScores[dim.key]).map((v) => v.toFixed(1)).join(',')
      ).join(' ');
      const dots = DIMENSIONS.map((dim, dimIdx) => {
        const [px, py] = pointAt(dimIdx, item.dimensionScores[dim.key]);
        return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.4" fill="${color}" stroke="#ffffff" stroke-width="1.2"><title>${escapeXml(item.offer.name)} - ${escapeXml(dim.label)}: ${item.dimensionScores[dim.key].toFixed(1)}</title></circle>`;
      }).join('');
      return `
        <polygon points="${pts}" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-width="2" stroke-linejoin="round" />
        ${dots}
      `;
    })
    .join('');

  const legend = items
    .map(
      (item, idx) =>
        `<span class="legend-item"><i class="legend-dot" style="background:${getOfferColor(idx)}"></i>${escapeXml(item.offer.name)}（${item.totalScore.toFixed(1)}分）</span>`
    )
    .join('');

  return `
    <div class="svg-box">
      <svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="六维能力雷达图">
        <title>各 Offer 六维评估雷达对比</title>
        ${gridPolygons}
        ${axes}
        ${ringLabels}
        ${polygons}
      </svg>
      <div class="chart-legend">${legend}</div>
    </div>
  `;
}

/**
 * 2. 年度薪酬结构堆叠图（原生 SVG）
 */
export function renderCompStackChart(evaluation) {
  const items = evaluation.offers || [];
  if (items.length === 0) {
    return '<div class="chart-empty">暂无 Offer 数据</div>';
  }

  const segmentsMeta = [
    { key: 'annualAfterTaxCash', label: '税后现金到手', color: '#175CD3', getVal: (f) => Math.max(0, f.annualAfterTaxCash) },
    { key: 'annualBilateralHousing', label: '双边公积金', color: '#0E9F6E', getVal: (f) => Math.max(0, f.annualBilateralHousing) },
    { key: 'annualPersonalSocial', label: '个人年社保', color: '#D97706', getVal: (f) => Math.max(0, f.annualPersonalSocial) },
    { key: 'totalTax', label: '全年个税', color: '#DC2626', getVal: (f) => Math.max(0, f.totalTax) },
  ];

  const rowHeight = 56;
  const topPad = 14;
  const bottomPad = 24;
  const leftPad = 112;
  const rightPad = 72;
  const barWidth = 290;
  const width = leftPad + barWidth + rightPad;
  const height = topPad + items.length * rowHeight + bottomPad;

  const totals = items.map((item) =>
    segmentsMeta.reduce((acc, seg) => acc + seg.getVal(item.financials), 0)
  );
  const maxTotal = Math.max(...totals, 1);

  const rows = items
    .map((item, idx) => {
      const y = topPad + idx * rowHeight;
      const barY = y + 12;
      const barH = 24;
      let cursorX = leftPad;
      const total = totals[idx];

      const rects = segmentsMeta
        .map((seg) => {
          const val = seg.getVal(item.financials);
          const w = (val / maxTotal) * barWidth;
          if (w <= 0.5) return '';
          const rectX = cursorX;
          cursorX += w;
          const labelInside =
            w >= 46
              ? `<text x="${(rectX + w / 2).toFixed(1)}" y="${(barY + 15.5).toFixed(1)}" text-anchor="middle" class="svg-bar-inner">${formatWan(val)}</text>`
              : '';
          return `
            <rect x="${rectX.toFixed(1)}" y="${barY}" width="${w.toFixed(1)}" height="${barH}" fill="${seg.color}" rx="2">
              <title>${escapeXml(item.offer.name)} - ${seg.label}: ¥${Math.round(val).toLocaleString('zh-CN')}</title>
            </rect>
            ${labelInside}
          `;
        })
        .join('');

      const nameTrimmed =
        item.offer.name.length > 10 ? `${item.offer.name.slice(0, 9)}…` : item.offer.name;

      return `
        <g>
          <text x="${leftPad - 10}" y="${barY + 16}" text-anchor="end" class="svg-row-label">${escapeXml(nameTrimmed)}</text>
          <rect x="${leftPad}" y="${barY}" width="${barWidth}" height="${barH}" fill="hsl(215 24% 95%)" rx="3" />
          ${rects}
          <text x="${(cursorX + 6).toFixed(1)}" y="${barY + 16}" class="svg-total-label">净 ${formatWan(item.financials.annualNetTotal)}</text>
          <text x="${leftPad}" y="${barY + 37}" class="svg-sub-caption">税前包 ${formatWan(total)} · 现金到手 ¥${Math.round(item.financials.annualAfterTaxCash).toLocaleString('zh-CN')}</text>
        </g>
      `;
    })
    .join('');

  const legend = segmentsMeta
    .map(
      (seg) =>
        `<span class="legend-item"><i class="legend-dot" style="background:${seg.color}"></i>${seg.label}</span>`
    )
    .join('');

  return `
    <div class="svg-box">
      <svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="年度薪酬结构堆叠图">
        <title>各 Offer 年度薪酬去向与净收益对比</title>
        ${rows}
      </svg>
      <div class="chart-legend">${legend}</div>
    </div>
  `;
}

/**
 * 3. 工时效率象限图 + 真实时薪对比条（原生 SVG）
 */
export function renderEfficiencyChart(evaluation) {
  const items = evaluation.offers || [];
  if (items.length === 0) {
    return '<div class="chart-empty">暂无 Offer 数据</div>';
  }

  // 象限图参数
  const width = 460;
  const height = 264;
  const pad = { top: 24, right: 24, bottom: 42, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const hoursArr = items.map((i) => i.financials.weeklyTotalHours);
  const netArr = items.map((i) => i.financials.annualNetTotal / 10000);

  const minX = Math.max(25, Math.floor(Math.min(...hoursArr, 40) / 5) * 5 - 5);
  const maxX = Math.max(60, Math.ceil(Math.max(...hoursArr, 55) / 5) * 5 + 5);
  const minY = Math.max(0, Math.floor(Math.min(...netArr, 15) / 5) * 5 - 5);
  const maxY = Math.max(minY + 10, Math.ceil(Math.max(...netArr, 30) / 5) * 5 + 5);

  const mapX = (h) => pad.left + ((h - minX) / (maxX - minX || 1)) * plotW;
  const mapY = (w) => pad.top + plotH - ((w - minY) / (maxY - minY || 1)) * plotH;

  const refHours = Math.min(maxX - 2, Math.max(minX + 2, 50));
  const avgNet = netArr.reduce((a, b) => a + b, 0) / netArr.length;
  const refX = mapX(refHours);
  const refY = mapY(avgNet);

  // 网格刻度
  const xTicks = [minX, Math.round((minX + maxX) / 2), maxX];
  const yTicks = [minY, Math.round((minY + maxY) / 2), maxY];

  const xGrid = xTicks
    .map((t) => {
      const gx = mapX(t);
      return `
        <line x1="${gx.toFixed(1)}" y1="${pad.top}" x2="${gx.toFixed(1)}" y2="${pad.top + plotH}" stroke="hsl(215 20% 91%)" stroke-width="1" />
        <text x="${gx.toFixed(1)}" y="${pad.top + plotH + 16}" text-anchor="middle" class="svg-tick-label">${t}h</text>
      `;
    })
    .join('');

  const yGrid = yTicks
    .map((t) => {
      const gy = mapY(t);
      return `
        <line x1="${pad.left}" y1="${gy.toFixed(1)}" x2="${pad.left + plotW}" y2="${gy.toFixed(1)}" stroke="hsl(215 20% 91%)" stroke-width="1" />
        <text x="${pad.left - 8}" y="${(gy + 4).toFixed(1)}" text-anchor="end" class="svg-tick-label">${t}w</text>
      `;
    })
    .join('');

  const bubbles = items
    .map((item, idx) => {
      const color = getOfferColor(idx);
      const bx = mapX(item.financials.weeklyTotalHours);
      const by = mapY(item.financials.annualNetTotal / 10000);
      const labelAnchor = bx > pad.left + plotW * 0.68 ? 'end' : 'start';
      const labelDx = labelAnchor === 'end' ? -11 : 11;
      const shortName =
        item.offer.name.length > 9 ? `${item.offer.name.slice(0, 8)}…` : item.offer.name;
      return `
        <circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="7.5" fill="${color}" fill-opacity="0.88" stroke="#ffffff" stroke-width="2">
          <title>${escapeXml(item.offer.name)}: 每周 ${item.financials.weeklyTotalHours.toFixed(1)}h · 净收益 ${(item.financials.annualNetTotal / 10000).toFixed(2)}万 · 含通勤时薪 ¥${item.financials.hourlyRateWithCommute.toFixed(1)}/h</title>
        </circle>
        <text x="${(bx + labelDx).toFixed(1)}" y="${(by + 4).toFixed(1)}" text-anchor="${labelAnchor}" class="svg-point-label">${escapeXml(shortName)}</text>
      `;
    })
    .join('');

  // 时薪条 SVG
  const maxHourly = Math.max(
    ...items.map((i) => Math.max(i.financials.hourlyRateNoCommute, i.financials.hourlyRateWithCommute)),
    1
  );
  const barRowH = 44;
  const barSvgH = 16 + items.length * barRowH;
  const barLeft = 112;
  const barMaxW = 246;

  const hourlyBars = items
    .map((item, idx) => {
      const y = 10 + idx * barRowH;
      const wNo = (item.financials.hourlyRateNoCommute / maxHourly) * barMaxW;
      const wWith = (item.financials.hourlyRateWithCommute / maxHourly) * barMaxW;
      const shortName =
        item.offer.name.length > 10 ? `${item.offer.name.slice(0, 9)}…` : item.offer.name;
      return `
        <g>
          <text x="${barLeft - 8}" y="${y + 20}" text-anchor="end" class="svg-row-label">${escapeXml(shortName)}</text>
          <rect x="${barLeft}" y="${y + 4}" width="${wNo.toFixed(1)}" height="11" rx="2" fill="hsl(215 65% 74%)" />
          <text x="${(barLeft + wNo + 6).toFixed(1)}" y="${y + 13}" class="svg-tick-label">不含通勤 ¥${item.financials.hourlyRateNoCommute.toFixed(1)}/h</text>
          <rect x="${barLeft}" y="${y + 19}" width="${wWith.toFixed(1)}" height="11" rx="2" fill="${getOfferColor(idx)}" />
          <text x="${(barLeft + wWith + 6).toFixed(1)}" y="${y + 28}" class="svg-point-label">含通勤 ¥${item.financials.hourlyRateWithCommute.toFixed(1)}/h</text>
        </g>
      `;
    })
    .join('');

  return `
    <div class="svg-box efficiency-stack">
      <svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="工时效率象限图">
        <title>每周总投入工时与年度综合净收益象限分布</title>
        <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="hsl(215 30% 98%)" stroke="hsl(215 20% 85%)" />
        ${xGrid}
        ${yGrid}
        <line x1="${refX.toFixed(1)}" y1="${pad.top}" x2="${refX.toFixed(1)}" y2="${pad.top + plotH}" stroke="hsl(215 25% 68%)" stroke-dasharray="4 4" />
        <line x1="${pad.left}" y1="${refY.toFixed(1)}" x2="${pad.left + plotW}" y2="${refY.toFixed(1)}" stroke="hsl(215 25% 68%)" stroke-dasharray="4 4" />
        <text x="${pad.left + 8}" y="${pad.top + 16}" class="svg-quadrant-label">高薪轻松区</text>
        <text x="${pad.left + plotW - 8}" y="${pad.top + 16}" text-anchor="end" class="svg-quadrant-label">高薪高压区</text>
        <text x="${pad.left + 8}" y="${pad.top + plotH - 8}" class="svg-quadrant-label">稳健适中区</text>
        <text x="${pad.left + plotW - 8}" y="${pad.top + plotH - 8}" text-anchor="end" class="svg-quadrant-label">低效内耗区</text>
        ${bubbles}
        <text x="${pad.left + plotW / 2}" y="${height - 6}" text-anchor="middle" class="svg-axis-caption">每周总投入工时（含往返通勤，小时）</text>
        <text x="14" y="${pad.top + plotH / 2}" text-anchor="middle" transform="rotate(-90 14 ${pad.top + plotH / 2})" class="svg-axis-caption">综合净收益（万元）</text>
      </svg>
      <svg viewBox="0 0 ${width} ${barSvgH}" width="100%" role="img" aria-label="真实时薪对比条">
        <title>不含通勤与含通勤真实时薪对比</title>
        ${hourlyBars}
      </svg>
    </div>
  `;
}
