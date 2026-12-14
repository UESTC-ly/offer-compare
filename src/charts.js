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

function buildGrowthLineSvg({ seriesList, years, title, yUnit, formatValue, ariaLabel }) {
  const width = 500;
  const height = 272;
  const pad = { top: 34, right: 68, bottom: 34, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const allVals = seriesList.flatMap((s) => s.points.map((p) => p.val));
  const minRaw = Math.min(...allVals, 0);
  const maxRaw = Math.max(...allVals, 10000);
  const yMin = minRaw < 0 ? Math.floor((minRaw / 10000) / 5) * 5 : 0;
  const yMaxWan = Math.max(yMin + 10, Math.ceil((maxRaw / 10000) * 1.15));

  const mapX = (yr) => {
    if (years <= 1) return pad.left + plotW / 2;
    return pad.left + ((yr - 1) / (years - 1)) * plotW;
  };
  const mapY = (val) => {
    const wan = val / 10000;
    return pad.top + plotH - ((wan - yMin) / (yMaxWan - yMin || 1)) * plotH;
  };

  const yTicks = [yMin, yMin + (yMaxWan - yMin) * 0.5, yMaxWan].map((v) => Math.round(v));
  const yGrid = yTicks
    .map((tick) => {
      const gy = mapY(tick * 10000);
      return `
        <line x1="${pad.left}" y1="${gy.toFixed(1)}" x2="${pad.left + plotW}" y2="${gy.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" />
        <text x="${pad.left - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" class="svg-tick-label">${tick}${yUnit}</text>
      `;
    })
    .join('');

  // years <= 12 时展示每一年 X 轴刻度，> 12 年时按合理间隔抽样并保留首尾
  let xTickYears = [];
  if (years <= 12) {
    xTickYears = Array.from({ length: years }, (_, idx) => idx + 1);
  } else {
    const step = Math.ceil(years / 8);
    const set = new Set([1, years]);
    for (let y = 1; y <= years; y += step) set.add(y);
    xTickYears = [...set].sort((a, b) => a - b);
  }

  const xGrid = xTickYears
    .map((yr) => {
      const gx = mapX(yr);
      const tickLabel = years >= 8 ? `${yr}年` : `第${yr}年`;
      return `
        <line x1="${gx.toFixed(1)}" y1="${pad.top}" x2="${gx.toFixed(1)}" y2="${pad.top + plotH}" stroke="#eef2f7" stroke-width="1" />
        <text x="${gx.toFixed(1)}" y="${pad.top + plotH + 16}" text-anchor="middle" class="svg-tick-label">${tickLabel}</text>
      `;
    })
    .join('');

  // 对终点标签进行轻量防重叠错位
  const endLabels = seriesList
    .map((s) => {
      const last = s.points[s.points.length - 1];
      return {
        ...s,
        last,
        x: mapX(last.year),
        y: mapY(last.val),
      };
    })
    .sort((a, b) => a.y - b.y);

  for (let i = 1; i < endLabels.length; i += 1) {
    if (endLabels[i].y - endLabels[i - 1].y < 14) {
      endLabels[i].y = endLabels[i - 1].y + 14;
    }
  }

  // 每年的折线与逐年节点圆点
  const lines = seriesList
    .map((s) => {
      const pts = s.points.map((p) => `${mapX(p.year).toFixed(1)},${mapY(p.val).toFixed(1)}`).join(' ');
      const dots = s.points
        .map((p) => {
          const isLast = p.year === years;
          const r = isLast ? '4.2' : '3.2';
          return `
            <circle
              cx="${mapX(p.year).toFixed(1)}"
              cy="${mapY(p.val).toFixed(1)}"
              r="${r}"
              fill="${s.color}"
              stroke="#ffffff"
              stroke-width="1.3"
              data-dot-year="${p.year}"
              data-base-r="${r}"
            >
              <title>${escapeXml(s.name)} 第${p.year}年: ¥${Math.round(p.val).toLocaleString('zh-CN')}</title>
            </circle>
          `;
        })
        .join('');
      return `
        <polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round" />
        ${dots}
      `;
    })
    .join('');

  // 逐年数值微标签（1..N-1 年展示紧凑万位数字，N 年展示右侧完整终点标签）
  const labelStep = years <= 10 ? 1 : Math.ceil(years / 8);
  const inlineDataLabels = [];
  const formatCompactWan = (v) => {
    const w = v / 10000;
    return Math.abs(w) >= 100 ? w.toFixed(0) : w.toFixed(1);
  };

  for (let yr = 1; yr < years; yr += labelStep) {
    const rankedAtYear = seriesList
      .map((s) => {
        const pt = s.points[yr - 1];
        return {
          color: s.color,
          val: pt.val,
          x: mapX(yr),
          y: mapY(pt.val),
        };
      })
      .sort((a, b) => a.y - b.y);

    if (rankedAtYear.length === 1) {
      const item = rankedAtYear[0];
      inlineDataLabels.push(
        `<text x="${item.x.toFixed(1)}" y="${Math.max(pad.top + 10, item.y - 8).toFixed(1)}" text-anchor="middle" class="svg-data-label" style="fill:${item.color}">${formatCompactWan(item.val)}</text>`
      );
    } else if (rankedAtYear.length >= 2) {
      const topItem = rankedAtYear[0];
      const bottomItem = rankedAtYear[rankedAtYear.length - 1];
      const topY = Math.max(pad.top + 10, topItem.y - 8);
      const bottomY = Math.min(pad.top + plotH - 4, bottomItem.y + 13);

      inlineDataLabels.push(
        `<text x="${topItem.x.toFixed(1)}" y="${topY.toFixed(1)}" text-anchor="middle" class="svg-data-label" style="fill:${topItem.color}">${formatCompactWan(topItem.val)}</text>`
      );
      if (Math.abs(bottomY - topY) >= 11) {
        inlineDataLabels.push(
          `<text x="${bottomItem.x.toFixed(1)}" y="${bottomY.toFixed(1)}" text-anchor="middle" class="svg-data-label" style="fill:${bottomItem.color}">${formatCompactWan(bottomItem.val)}</text>`
        );
      }
      // 3 条及以上曲线时，若中间曲线与上下均有足够间距则标注
      for (let m = 1; m < rankedAtYear.length - 1; m += 1) {
        const mid = rankedAtYear[m];
        if (mid.y - topY >= 16 && bottomY - mid.y >= 16) {
          inlineDataLabels.push(
            `<text x="${mid.x.toFixed(1)}" y="${(mid.y - 6).toFixed(1)}" text-anchor="middle" class="svg-data-label" style="fill:${mid.color}">${formatCompactWan(mid.val)}</text>`
          );
        }
      }
    }
  }

  const labelTags = endLabels
    .map(
      (item) =>
        `<text x="${(item.x + 7).toFixed(1)}" y="${(item.y + 3.5).toFixed(1)}" class="svg-point-label" style="fill:${item.color}">${escapeXml(formatValue(item.last.val))}</text>`
    )
    .join('');

  // 悬停/点击对齐热区列
  const colWidth = years > 1 ? plotW / (years - 1) : plotW;
  const hitCols = Array.from({ length: years }, (_, idx) => {
    const yr = idx + 1;
    const cx = mapX(yr);
    const rx = Math.max(pad.left, cx - colWidth / 2);
    const rw = Math.min(pad.left + plotW, cx + colWidth / 2) - rx;
    return `<rect x="${rx.toFixed(1)}" y="${pad.top}" width="${Math.max(4, rw).toFixed(1)}" height="${plotH}" class="svg-hit-col" data-chart-year="${yr}" data-x="${cx.toFixed(1)}" />`;
  }).join('');

  return `
    <div class="growth-chart-item">
      <h4 class="growth-chart-title">${escapeXml(title)}</h4>
      <svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${escapeXml(ariaLabel)}">
        <title>${escapeXml(title)}</title>
        <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="#f8fafc" stroke="#e2e8f0" rx="4" />
        ${yGrid}
        ${xGrid}
        <line class="svg-hover-line" data-hover-line hidden x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" />
        ${lines}
        ${inlineDataLabels.join('')}
        ${labelTags}
        <g class="svg-hit-layer">${hitCols}</g>
      </svg>
    </div>
  `;
}

function formatRaiseShort(amount) {
  const num = Number(amount) || 0;
  if (num <= 0) return '0';
  if (num >= 10000) {
    const wan = num / 10000;
    return Number.isInteger(wan) ? `${wan}万` : `${wan.toFixed(1)}万`;
  }
  return `¥${Math.round(num).toLocaleString('zh-CN')}`;
}

/**
 * 4. 未来 N 年年薪与累计薪资走势双图（原生 SVG，含逐年数值、悬停/点击联动读数）
 */
export function renderGrowthProjectionChart(projections, options = {}) {
  if (!Array.isArray(projections) || projections.length === 0) {
    return '<div class="chart-empty">暂无推演数据</div>';
  }

  const isPreTax = options.growthTaxBasis === 'preTax';
  const useLivingCost = !isPreTax && Boolean(options.useLivingCost);
  const years = projections[0].projection.years;
  const formatWan2 = (val) => `${(val / 10000).toFixed(1)}万`;

  const annualSeries = projections.map((entry, idx) => ({
    name: entry.offer.name,
    color: getOfferColor(entry.colorIndex ?? idx),
    points: entry.projection.timeline.map((t) => ({
      year: t.year,
      val: isPreTax ? t.grossTotalPackage : t.annualNetTotal,
    })),
  }));

  const assetSeries = projections.map((entry, idx) => ({
    name: entry.offer.name,
    color: getOfferColor(entry.colorIndex ?? idx),
    points: entry.projection.timeline.map((t) => ({
      year: t.year,
      val: isPreTax
        ? t.cumulativeGrossTotal
        : useLivingCost
          ? t.cumulativeNetAssets
          : t.cumulativeNetTotal,
    })),
  }));

  const annualTitle = isPreTax
    ? `未来 ${years} 年税前总收入(含公司公积金)走势（单位：万）`
    : `未来 ${years} 年税后年收入(含公积金)走势（单位：万）`;

  const assetTitle = isPreTax
    ? `未来 ${years} 年累计税前薪资(含公司公积金)（单位：万）`
    : useLivingCost
      ? `未来 ${years} 年扣生活成本累计净薪资（单位：万）`
      : `未来 ${years} 年累计税后薪资(含双边公积金)（单位：万）`;

  const annualSvg = buildGrowthLineSvg({
    seriesList: annualSeries,
    years,
    title: annualTitle,
    yUnit: 'w',
    formatValue: formatWan2,
    ariaLabel: isPreTax ? '未来多年税前总收入走势图' : '未来多年税后年收入走势图',
  });

  const assetSvg = buildGrowthLineSvg({
    seriesList: assetSeries,
    years,
    title: assetTitle,
    yUnit: 'w',
    formatValue: formatWan2,
    ariaLabel: isPreTax ? '未来多年累计税前薪资走势图' : '未来多年累计税后薪资走势图',
  });

  const legend = projections
    .map((entry, idx) => {
      const color = getOfferColor(entry.colorIndex ?? idx);
      const finalAsset = isPreTax
        ? entry.projection.finalYear.cumulativeGrossTotal
        : useLivingCost
          ? entry.projection.finalYear.cumulativeNetAssets
          : entry.projection.finalYear.cumulativeNetTotal;
      const sumTag = isPreTax ? '累计税前薪资' : '累计薪资';
      return `<span class="legend-item"><i class="legend-dot" style="background:${color}"></i>${escapeXml(entry.offer.name)}（每3年+${formatRaiseShort(entry.projection.raiseAmountPer3Years)} · ${years}年${sumTag} ${formatWan2(finalAsset)}）</span>`;
    })
    .join('');

  const basisHint = isPreTax ? '税前年薪与累计税前薪资' : '税后年薪与累计薪资';

  return `
    <div class="svg-box">
      <div class="growth-hover-readout" id="growthHoverReadout" data-default-prompt="1">
        将鼠标悬停或点击图表任意年份，查看对应年份的精确${basisHint}（下方明细表同步列出第 1–${years} 年全部数值）
      </div>
      <div class="growth-charts-grid">
        ${annualSvg}
        ${assetSvg}
      </div>
      <div class="chart-legend">${legend}</div>
    </div>
  `;
}
