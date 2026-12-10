import {
  DIMENSIONS,
  WEIGHT_PRESETS,
  evaluateOffers,
} from './scoring.js';
import {
  CITY_PRESETS,
  OFFER_COLORS,
  SCENARIO_PRESETS,
  SCHEDULE_PRESETS,
  createDefaultOffer,
} from './presets.js';
import {
  renderCompStackChart,
  renderEfficiencyChart,
  renderRadarChart,
} from './charts.js';

const STORAGE_KEY = 'offer-compare-state-v1';

function cloneOffers(offers) {
  return offers.map((o) => ({ ...o }));
}

function createInitialState() {
  const defaultScenario = SCENARIO_PRESETS.default;
  return {
    scenarioKey: defaultScenario.key,
    weightPresetKey: 'balanced',
    weights: { ...WEIGHT_PRESETS.balanced.weights },
    equityTaxMode: 'separate',
    useLivingCost: false,
    offers: cloneOffers(defaultScenario.offers),
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.offers) || parsed.offers.length === 0) {
      return createInitialState();
    }
    const base = createInitialState();
    return {
      ...base,
      scenarioKey: parsed.scenarioKey || 'custom',
      weightPresetKey: parsed.weightPresetKey || 'custom',
      weights: { ...base.weights, ...(parsed.weights || {}) },
      equityTaxMode: parsed.equityTaxMode === 'combined' ? 'combined' : 'separate',
      useLivingCost: Boolean(parsed.useLivingCost),
      offers: parsed.offers.map((o, idx) =>
        createDefaultOffer({
          ...o,
          id: o.id || `offer-restored-${idx + 1}`,
          name: o.name || `Offer ${idx + 1}`,
        })
      ),
    };
  } catch {
    return createInitialState();
  }
}

let state = loadState();
let toastTimer = null;

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 忽略无痕模式或存储受限错误
  }
}

function showToast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('is-visible');
  }, 2400);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(val) {
  return `¥${Math.round(val).toLocaleString('zh-CN')}`;
}

function nextOfferName() {
  const existing = new Set(state.offers.map((o) => o.name));
  let idx = state.offers.length + 1;
  while (existing.has(`Offer ${idx}`)) idx += 1;
  return `Offer ${idx}`;
}

function renderToolbar() {
  const scenarioSelect = document.getElementById('scenarioSelect');
  if (scenarioSelect) {
    const optionsHtml = Object.values(SCENARIO_PRESETS)
      .map(
        (sc) =>
          `<option value="${sc.key}" ${state.scenarioKey === sc.key ? 'selected' : ''}>${escapeHtml(sc.label)}</option>`
      )
      .join('');
    const customOpt =
      state.scenarioKey === 'custom' ? '<option value="custom" selected>自定义方案</option>' : '';
    scenarioSelect.innerHTML = `${optionsHtml}${customOpt}`;
  }

  const equitySelect = document.getElementById('equityTaxModeSelect');
  if (equitySelect) {
    equitySelect.value = state.equityTaxMode;
  }

  const livingToggle = document.getElementById('useLivingCostToggle');
  if (livingToggle) {
    livingToggle.checked = state.useLivingCost;
  }
}

function renderWeightControls(evaluation) {
  const pillsHost = document.getElementById('weightPresetButtons');
  if (pillsHost) {
    pillsHost.innerHTML = Object.values(WEIGHT_PRESETS)
      .map(
        (preset) =>
          `<button type="button" class="preset-pill ${state.weightPresetKey === preset.key ? 'is-active' : ''}" data-weight-preset="${preset.key}" title="${escapeHtml(preset.description)}">${escapeHtml(preset.label)}</button>`
      )
      .join('');
  }

  const slidersHost = document.getElementById('weightSlidersGrid');
  if (slidersHost) {
    slidersHost.innerHTML = DIMENSIONS.map((dim) => {
      const rawVal = state.weights[dim.key] ?? 0;
      const pct = evaluation.weights.percents[dim.key] ?? 0;
      return `
        <div class="weight-slider-item">
          <div class="weight-slider-top">
            <label for="weight-${dim.key}">${escapeHtml(dim.label)}</label>
            <span class="weight-pct tabular" data-weight-pct="${dim.key}">${pct}%</span>
          </div>
          <input type="range" id="weight-${dim.key}" data-weight-key="${dim.key}" min="0" max="60" step="1" value="${rawVal}" />
        </div>
      `;
    }).join('');
  }
}

function updateWeightPercentagesOnly(evaluation) {
  for (const dim of DIMENSIONS) {
    const pctEl = document.querySelector(`[data-weight-pct="${dim.key}"]`);
    if (pctEl) {
      pctEl.textContent = `${evaluation.weights.percents[dim.key]}%`;
    }
  }
  const pills = document.querySelectorAll('[data-weight-preset]');
  for (const btn of pills) {
    btn.classList.toggle('is-active', btn.dataset.weightPreset === state.weightPresetKey);
  }
}

function renderNumberField(offerId, field, label, value, unit, step = '1') {
  const inputId = `field-${offerId}-${field}`;
  return `
    <div class="field">
      <label for="${inputId}">${escapeHtml(label)}</label>
      <div class="input-unit">
        <input
          id="${inputId}"
          type="number"
          min="0"
          step="${step}"
          value="${value}"
          data-offer-id="${offerId}"
          data-field="${field}"
        />
        <span class="unit">${escapeHtml(unit)}</span>
      </div>
    </div>
  `;
}

function renderSliderField(offerId, field, label, value) {
  const inputId = `field-${offerId}-${field}`;
  return `
    <div class="slider-field">
      <div class="slider-field-head">
        <label for="${inputId}">${escapeHtml(label)}</label>
        <span class="slider-val tabular" data-slider-display="${offerId}:${field}">${value} / 10</span>
      </div>
      <input
        id="${inputId}"
        type="range"
        min="1"
        max="10"
        step="1"
        value="${value}"
        data-offer-id="${offerId}"
        data-field="${field}"
      />
    </div>
  `;
}

function buildSummaryMarkup(item) {
  const f = item.financials;
  return `
    <div class="summary-kpi">
      <div class="summary-kpi-label">年度综合净收益</div>
      <div class="summary-kpi-val is-primary tabular">${formatMoney(f.annualNetTotal)}</div>
      <div class="summary-kpi-sub tabular">常态 ${formatMoney(f.steadyStateNetTotal)}</div>
    </div>
    <div class="summary-kpi">
      <div class="summary-kpi-label">年度税后现金到手</div>
      <div class="summary-kpi-val tabular">${formatMoney(f.annualAfterTaxCash)}</div>
      <div class="summary-kpi-sub tabular">双边公积金 ${formatMoney(f.annualBilateralHousing)}</div>
    </div>
    <div class="summary-kpi">
      <div class="summary-kpi-label">全年个税 / 社保</div>
      <div class="summary-kpi-val tabular">${formatMoney(f.totalTax)}</div>
      <div class="summary-kpi-sub tabular">个人社保 ${formatMoney(f.annualPersonalSocial)}</div>
    </div>
    <div class="summary-kpi">
      <div class="summary-kpi-label">含通勤真实时薪</div>
      <div class="summary-kpi-val tabular">¥${f.hourlyRateWithCommute.toFixed(1)}/h</div>
      <div class="summary-kpi-sub tabular">综合评分 ${item.totalScore.toFixed(1)}</div>
    </div>
  `;
}

function buildWarningsMarkup(item) {
  const warnings = item.financials.warnings;
  if (!warnings || warnings.length === 0) return '';
  return warnings
    .map(
      (w) => `
      <div class="warning-banner sev-${w.severity}">
        <strong>${escapeHtml(w.title)}：</strong>${escapeHtml(w.detail)}
      </div>
    `
    )
    .join('');
}

function buildWlbHintMarkup(item) {
  const f = item.financials;
  return `
    <span>每周总投入 <strong class="tabular">${f.weeklyTotalHours.toFixed(1)}h</strong>（含通勤），客观 WLB 参考分：<strong class="tabular">${f.objectiveWlb.toFixed(1)} / 10</strong></span>
    <button type="button" class="btn btn-xs btn-secondary" data-action="adopt-wlb" data-offer-id="${item.offer.id}">采纳参考分</button>
  `;
}

function renderOfferCards(evaluation) {
  const grid = document.getElementById('offerCardsGrid');
  if (!grid) return;

  const cityOptions = Object.values(CITY_PRESETS)
    .map((c) => `<option value="${c.key}">${escapeHtml(c.label)}</option>`)
    .join('');

  const canDelete = state.offers.length > 1;

  grid.innerHTML = evaluation.offers
    .map((item, idx) => {
      const o = item.offer;
      const color = OFFER_COLORS[idx % OFFER_COLORS.length];

      return `
      <article class="offer-card" data-offer-card="${o.id}" style="--offer-color: ${color}">
        <div class="offer-card-head">
          <div class="offer-title-wrap">
            <span class="offer-dot" aria-hidden="true"></span>
            <input
              type="text"
              class="offer-name-input"
              value="${escapeHtml(o.name)}"
              aria-label="Offer 名称"
              data-offer-id="${o.id}"
              data-field="name"
            />
          </div>
          <div class="offer-card-actions">
            <button type="button" class="btn btn-xs btn-secondary" data-action="duplicate-offer" data-offer-id="${o.id}" title="复制此 Offer">复制</button>
            ${
              canDelete
                ? `<button type="button" class="btn btn-xs btn-danger-ghost" data-action="delete-offer" data-offer-id="${o.id}" aria-label="删除 ${escapeHtml(o.name)}" title="删除 Offer">×</button>`
                : ''
            }
          </div>
        </div>

        <div class="card-summary-grid" data-card-summary="${o.id}">
          ${buildSummaryMarkup(item)}
        </div>

        <div class="card-warnings" data-card-warnings="${o.id}">
          ${buildWarningsMarkup(item)}
        </div>

        <section class="sub-panel">
          <div class="sub-panel-head">
            <h3 class="sub-panel-title">基本薪资 & 公积金</h3>
            <div class="sub-panel-tools">
              <button type="button" class="btn btn-xs btn-secondary" data-action="sync-bases" data-offer-id="${o.id}">基数同步月薪</button>
              <select class="city-select" aria-label="填充城市五险一金参考基数" data-action="apply-city" data-offer-id="${o.id}">
                <option value="">城市参考填充…</option>
                ${cityOptions}
              </select>
            </div>
          </div>
          <div class="field-grid">
            ${renderNumberField(o.id, 'baseSalary', '基础月薪', o.baseSalary, '元/月', '500')}
            ${renderNumberField(o.id, 'housingBase', '缴纳基数', o.housingBase, '元', '500')}
            ${renderNumberField(o.id, 'housingPersonalRate', '个人比例', o.housingPersonalRate, '%', '0.5')}
            ${renderNumberField(o.id, 'housingCompanyRate', '公司比例', o.housingCompanyRate, '%', '0.5')}
          </div>
        </section>

        <section class="sub-panel">
          <div class="sub-panel-head">
            <h3 class="sub-panel-title">社保（养老 / 医疗 / 生育 / 失业）</h3>
          </div>
          <div class="social-pair-grid">
            ${renderNumberField(o.id, 'pensionBase', '养老保险基数', o.pensionBase, '元', '500')}
            ${renderNumberField(o.id, 'pensionRate', '养老保险比例', o.pensionRate, '%', '0.5')}
            ${renderNumberField(o.id, 'medicalBase', '医疗保险基数', o.medicalBase, '元', '500')}
            ${renderNumberField(o.id, 'medicalRate', '医疗保险比例', o.medicalRate, '%', '0.5')}
            ${renderNumberField(o.id, 'maternityBase', '生育保险基数', o.maternityBase, '元', '500')}
            ${renderNumberField(o.id, 'maternityRate', '生育保险比例', o.maternityRate, '%', '0.5')}
            ${renderNumberField(o.id, 'unemploymentBase', '失业保险基数', o.unemploymentBase, '元', '500')}
            ${renderNumberField(o.id, 'unemploymentRate', '失业保险比例', o.unemploymentRate, '%', '0.1')}
          </div>
        </section>

        <section class="sub-panel">
          <div class="sub-panel-head">
            <h3 class="sub-panel-title">年终奖 & 其他</h3>
          </div>
          <div class="field-grid">
            ${renderNumberField(o.id, 'bonusSeparate', '年终奖(单独计税)', o.bonusSeparate, '元/年', '1000')}
            ${renderNumberField(o.id, 'bonusCombined', '年终奖(并入工资)', o.bonusCombined, '元/年', '1000')}
            ${renderNumberField(o.id, 'equityBuyback', '期权回购(年)', o.equityBuyback, '元/年', '1000')}
            ${renderNumberField(o.id, 'signOnBonus', '当年签字费', o.signOnBonus, '元', '1000')}
          </div>
        </section>

        <details class="sub-panel">
          <summary>补充津贴、专项扣除与生活成本</summary>
          <div class="field-grid field-grid-3">
            ${renderNumberField(o.id, 'monthlyAllowance', '月度补贴(餐/房/交通)', o.monthlyAllowance, '元/月', '100')}
            ${renderNumberField(o.id, 'specialDeduction', '专项附加扣除', o.specialDeduction, '元/月', '100')}
            ${renderNumberField(o.id, 'monthlyLivingCost', '当地月均生活成本', o.monthlyLivingCost, '元/月', '500')}
          </div>
        </details>

        <section class="sub-panel">
          <div class="sub-panel-head">
            <h3 class="sub-panel-title">工作强度与时间成本</h3>
          </div>
          <div class="schedule-pills">
            ${SCHEDULE_PRESETS.map(
              (sp) =>
                `<button type="button" class="schedule-pill" data-action="apply-schedule" data-offer-id="${o.id}" data-schedule-key="${sp.key}">${escapeHtml(sp.label)}</button>`
            ).join('')}
          </div>
          <div class="field-grid">
            ${renderNumberField(o.id, 'workDaysPerWeek', '每周工作天数', o.workDaysPerWeek, '天', '0.5')}
            ${renderNumberField(o.id, 'dailyWorkHours', '日均工作时长', o.dailyWorkHours, '小时', '0.5')}
            ${renderNumberField(o.id, 'commuteMinutesOneWay', '单程通勤时间', o.commuteMinutesOneWay, '分钟', '5')}
            ${renderNumberField(o.id, 'annualLeaveDays', '年假天数', o.annualLeaveDays, '天/年', '1')}
          </div>
          <div class="wlb-hint-bar" data-wlb-hint="${o.id}">
            ${buildWlbHintMarkup(item)}
          </div>
          <div class="soft-sliders-grid" style="margin-top:10px;">
            ${renderSliderField(o.id, 'wlbSubjective', '主观 WLB 舒适度', o.wlbSubjective)}
          </div>
        </section>

        <section class="sub-panel">
          <div class="sub-panel-head">
            <h3 class="sub-panel-title">未来发展与综合软实力</h3>
          </div>
          <div class="soft-sliders-grid">
            ${renderSliderField(o.id, 'growthTech', '技术/业务成长', o.growthTech)}
            ${renderSliderField(o.id, 'growthBrand', '平台背书/品牌', o.growthBrand)}
            ${renderSliderField(o.id, 'growthPromotion', '晋升与涨薪空间', o.growthPromotion)}
            ${renderSliderField(o.id, 'stability', '岗位稳定性', o.stability)}
            ${renderSliderField(o.id, 'teamCulture', '团队与直属领导', o.teamCulture)}
            ${renderSliderField(o.id, 'cityFit', '城市与生活适配', o.cityFit)}
          </div>
        </section>
      </article>
      `;
    })
    .join('');
}

function renderVerdict(evaluation) {
  const badge = document.getElementById('confidenceBadge');
  const host = document.getElementById('verdictContent');
  if (!host || !badge) return;

  badge.textContent = evaluation.confidenceTier;
  badge.className = 'badge';
  if (evaluation.confidenceTier === '明确推荐') badge.classList.add('tier-strong');
  else if (evaluation.confidenceTier === '综合略优') badge.classList.add('tier-slight');
  else if (evaluation.confidenceTier === '势均力敌') badge.classList.add('tier-close');

  const winner = evaluation.winner;
  if (!winner) {
    host.innerHTML = '<p>请添加至少一份 Offer。</p>';
    return;
  }

  const winnerIdx = evaluation.offers.findIndex((i) => i.offer.id === winner.offer.id);
  const winnerColor = OFFER_COLORS[Math.max(0, winnerIdx) % OFFER_COLORS.length];

  const reasonsHtml =
    evaluation.winningReasons.length > 0
      ? evaluation.winningReasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')
      : '<li>在当前评分维度下表现均衡。</li>';

  const tradeoffsHtml =
    evaluation.tradeoffs.length > 0
      ? evaluation.tradeoffs.map((t) => `<li>${escapeHtml(t)}</li>`).join('')
      : '<li>未检测到显著短板或税务风险预警。</li>';

  const sensitivityCards = evaluation.sensitivity
    .map(
      (s) => `
      <div class="sensitivity-item ${s.flipped ? 'is-flipped' : ''}">
        <div class="sensitivity-preset">${escapeHtml(s.label)}</div>
        <div class="sensitivity-winner">${escapeHtml(s.winnerName)}</div>
        <div class="sensitivity-gap tabular">${s.flipped ? '发生反转 · ' : ''}领先 ${s.scoreGap.toFixed(1)} 分</div>
      </div>
    `
    )
    .join('');

  const reversalBox =
    evaluation.reversalInsights.length > 0
      ? `<div class="reversal-alert"><strong>偏好反转提示：</strong>${evaluation.reversalInsights.map(escapeHtml).join(' ')}</div>`
      : evaluation.ranked.length > 1
        ? '<div class="reversal-stable">稳健性检验：切换四套常见权重预设后，首选推荐结论均保持一致。</div>'
        : '';

  host.innerHTML = `
    <div class="verdict-hero">
      <div class="verdict-winner-row">
        <div class="verdict-winner-name">
          <span class="offer-dot" style="background:${winnerColor}"></span>
          <span>推荐选择：${escapeHtml(winner.offer.name)}</span>
        </div>
        <div class="verdict-score tabular">${winner.totalScore.toFixed(1)} 分</div>
      </div>
      <p class="verdict-subtitle">${escapeHtml(evaluation.confidenceDetail)}</p>
      <div class="verdict-lists">
        <div class="verdict-list-box">
          <h4>核心胜出理由</h4>
          <ul>${reasonsHtml}</ul>
        </div>
        <div class="verdict-list-box">
          <h4>需权衡的短板与预警</h4>
          <ul>${tradeoffsHtml}</ul>
        </div>
      </div>
    </div>

    <div class="sensitivity-box">
      <h4>偏好敏感度反事实检验（四套预设对比）</h4>
      <div class="sensitivity-grid">${sensitivityCards}</div>
      ${reversalBox}
    </div>
  `;
}

function renderCharts(evaluation) {
  const radar = document.getElementById('radarChartContainer');
  const comp = document.getElementById('compChartContainer');
  const eff = document.getElementById('efficiencyChartContainer');
  if (radar) radar.innerHTML = renderRadarChart(evaluation);
  if (comp) comp.innerHTML = renderCompStackChart(evaluation);
  if (eff) eff.innerHTML = renderEfficiencyChart(evaluation);
}

function renderMatrixTable(evaluation) {
  const table = document.getElementById('compareMatrixTable');
  if (!table) return;
  const items = evaluation.offers;
  if (items.length === 0) {
    table.innerHTML = '';
    return;
  }

  const headCols = items
    .map((i) => `<th>${escapeHtml(i.offer.name)}（#${i.rank}）</th>`)
    .join('');

  const rowsConfig = [
    { group: '综合结果与收益' },
    { label: '综合决策评分', get: (i) => i.totalScore, fmt: (v) => `${v.toFixed(1)} 分`, best: 'max' },
    { label: '年度税前现金总包', get: (i) => i.financials.grossAnnualCash, fmt: formatMoney, best: 'max' },
    { label: '年度税后现金到手', get: (i) => i.financials.annualAfterTaxCash, fmt: formatMoney, best: 'max' },
    { label: '双边年公积金（个人+公司）', get: (i) => i.financials.annualBilateralHousing, fmt: formatMoney, best: 'max' },
    { label: '年度综合净收益（含双边公积金）', get: (i) => i.financials.annualNetTotal, fmt: formatMoney, best: 'max' },
    { label: '次年常态综合净收益（剔除签字费）', get: (i) => i.financials.steadyStateNetTotal, fmt: formatMoney, best: 'max' },
    { label: '扣除生活成本年净结余', get: (i) => i.financials.annualNetSavings, fmt: formatMoney, best: 'max' },
    { group: '五险一金与个税明细' },
    { label: '个人月度社保', get: (i) => i.financials.monthlyPersonalSocial, fmt: formatMoney, best: null },
    { label: '个人年度社保', get: (i) => i.financials.annualPersonalSocial, fmt: formatMoney, best: null },
    { label: '双边月度公积金', get: (i) => i.financials.monthlyBilateralHousing, fmt: formatMoney, best: 'max' },
    { label: '综合所得应纳税所得额', get: (i) => i.financials.taxableComprehensiveIncome, fmt: formatMoney, best: null },
    { label: '全年个税合计', get: (i) => i.financials.totalTax, fmt: formatMoney, best: 'min' },
    { group: '工时与真实时薪' },
    { label: '年工作天数', get: (i) => i.financials.annualWorkDays, fmt: (v) => `${v.toFixed(1)} 天`, best: 'min' },
    { label: '每周总投入工时（含通勤）', get: (i) => i.financials.weeklyTotalHours, fmt: (v) => `${v.toFixed(1)} 小时`, best: 'min' },
    { label: '不含通勤真实时薪', get: (i) => i.financials.hourlyRateNoCommute, fmt: (v) => `¥${v.toFixed(1)}/h`, best: 'max' },
    { label: '含通勤真实时薪', get: (i) => i.financials.hourlyRateWithCommute, fmt: (v) => `¥${v.toFixed(1)}/h`, best: 'max' },
    { group: '六维得分（0-100）' },
    ...DIMENSIONS.map((dim) => ({
      label: dim.label,
      get: (i) => i.dimensionScores[dim.key],
      fmt: (v) => `${v.toFixed(1)}`,
      best: 'max',
    })),
  ];

  const bodyHtml = rowsConfig
    .map((row) => {
      if (row.group) {
        return `<tr class="group-row"><td colspan="${items.length + 1}">${escapeHtml(row.group)}</td></tr>`;
      }
      const vals = items.map((i) => row.get(i));
      const targetBest =
        items.length > 1 && row.best
          ? row.best === 'max'
            ? Math.max(...vals)
            : Math.min(...vals)
          : null;
      const allEqual = vals.every((v) => Math.abs(v - vals[0]) < 0.001);

      const cells = vals
        .map((v) => {
          const isBest = targetBest !== null && !allEqual && Math.abs(v - targetBest) < 0.001;
          return `<td class="tabular ${isBest ? 'is-best' : ''}">${row.fmt(v)}</td>`;
        })
        .join('');

      return `<tr><td>${escapeHtml(row.label)}</td>${cells}</tr>`;
    })
    .join('');

  table.innerHTML = `
    <thead>
      <tr>
        <th>对比指标</th>
        ${headCols}
      </tr>
    </thead>
    <tbody>${bodyHtml}</tbody>
  `;
}

/**
 * 局部更新计算产物（不重建 Offer 卡片输入 DOM，保证持续输入绝不丢失焦点）
 */
function updateComputedOutputs(evaluation, targetOfferId = null) {
  const targets = targetOfferId
    ? evaluation.offers.filter((i) => i.offer.id === targetOfferId)
    : evaluation.offers;

  for (const item of targets) {
    const id = item.offer.id;
    const summaryEl = document.querySelector(`[data-card-summary="${id}"]`);
    if (summaryEl) summaryEl.innerHTML = buildSummaryMarkup(item);

    const warnEl = document.querySelector(`[data-card-warnings="${id}"]`);
    if (warnEl) warnEl.innerHTML = buildWarningsMarkup(item);

    const wlbEl = document.querySelector(`[data-wlb-hint="${id}"]`);
    if (wlbEl) wlbEl.innerHTML = buildWlbHintMarkup(item);
  }

  updateWeightPercentagesOnly(evaluation);
  renderVerdict(evaluation);
  renderCharts(evaluation);
  renderMatrixTable(evaluation);
}

function getEvaluation() {
  return evaluateOffers(state.offers, {
    weights: state.weights,
    equityTaxMode: state.equityTaxMode,
    useLivingCost: state.useLivingCost,
  });
}

function fullRender() {
  const evaluation = getEvaluation();
  renderToolbar();
  renderWeightControls(evaluation);
  renderOfferCards(evaluation);
  renderVerdict(evaluation);
  renderCharts(evaluation);
  renderMatrixTable(evaluation);
}

function syncOfferInputsInPlace(offer) {
  for (const [field, value] of Object.entries(offer)) {
    const inputEl = document.querySelector(`[data-offer-id="${offer.id}"][data-field="${field}"]`);
    if (inputEl && document.activeElement !== inputEl) {
      inputEl.value = String(value);
    }
    const sliderDisp = document.querySelector(`[data-slider-display="${offer.id}:${field}"]`);
    if (sliderDisp) {
      sliderDisp.textContent = `${value} / 10`;
    }
  }
}

function buildMarkdownReport(evaluation) {
  const lines = [];
  lines.push('# Offer 综合对比决策报告');
  lines.push('');
  lines.push(`- **当前首选推荐**：${evaluation.winner ? `${evaluation.winner.offer.name}（${evaluation.winner.totalScore.toFixed(1)} 分 · ${evaluation.confidenceTier}）` : '无'}`);
  lines.push(`- **期权计税模式**：${state.equityTaxMode === 'separate' ? '单独计税' : '并入综合所得'}`);
  lines.push(`- **生活成本开关**：${state.useLivingCost ? '按扣除生活成本净结余评分' : '按年度综合净收益评分'}`);
  lines.push('');
  if (evaluation.winningReasons.length > 0) {
    lines.push('## 核心胜出理由');
    for (const r of evaluation.winningReasons) lines.push(`- ${r}`);
    lines.push('');
  }
  if (evaluation.tradeoffs.length > 0) {
    lines.push('## 需权衡的短板与预警');
    for (const t of evaluation.tradeoffs) lines.push(`- ${t}`);
    lines.push('');
  }
  if (evaluation.reversalInsights.length > 0) {
    lines.push('## 偏好反转提醒');
    for (const r of evaluation.reversalInsights) lines.push(`- ${r}`);
    lines.push('');
  }
  lines.push('## 关键指标对比');
  lines.push('');
  lines.push('| Offer | 综合评分 | 年度综合净收益 | 年度税后现金 | 全年个税 | 每周投入工时 | 含通勤真实时薪 |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const item of evaluation.ranked) {
    const f = item.financials;
    lines.push(
      `| ${item.offer.name} | ${item.totalScore.toFixed(1)} | ${formatMoney(f.annualNetTotal)} | ${formatMoney(f.annualAfterTaxCash)} | ${formatMoney(f.totalTax)} | ${f.weeklyTotalHours.toFixed(1)}h | ¥${f.hourlyRateWithCommute.toFixed(1)}/h |`
    );
  }
  lines.push('');
  return lines.join('\n');
}

function downloadTextFile(filename, content, mimeType) {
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

function bindEvents() {
  // 场景切换
  document.getElementById('scenarioSelect')?.addEventListener('change', (e) => {
    const key = e.target.value;
    const preset = SCENARIO_PRESETS[key];
    if (!preset) return;
    state.scenarioKey = key;
    state.offers = cloneOffers(preset.offers);
    saveState();
    fullRender();
    showToast(`已切换场景：${preset.label}`);
  });

  // 期权计税模式
  document.getElementById('equityTaxModeSelect')?.addEventListener('change', (e) => {
    state.equityTaxMode = e.target.value === 'combined' ? 'combined' : 'separate';
    saveState();
    updateComputedOutputs(getEvaluation());
  });

  // 生活成本评分开关
  document.getElementById('useLivingCostToggle')?.addEventListener('change', (e) => {
    state.useLivingCost = Boolean(e.target.checked);
    saveState();
    updateComputedOutputs(getEvaluation());
  });

  // 添加 Offer
  document.getElementById('addOfferBtn')?.addEventListener('click', () => {
    const newOffer = createDefaultOffer({ name: nextOfferName() });
    state.offers.push(newOffer);
    state.scenarioKey = 'custom';
    saveState();
    fullRender();
    showToast(`已添加 ${newOffer.name}`);
  });

  // 重置默认
  document.getElementById('resetBtn')?.addEventListener('click', () => {
    state = createInitialState();
    saveState();
    fullRender();
    showToast('已重置为默认基准对比场景');
  });

  // 导出 Markdown
  document.getElementById('exportMdBtn')?.addEventListener('click', () => {
    const md = buildMarkdownReport(getEvaluation());
    downloadTextFile('offer-compare-report.md', md, 'text/markdown;charset=utf-8');
    showToast('已导出 Markdown 决策报告');
  });

  // 导出 JSON
  document.getElementById('exportJsonBtn')?.addEventListener('click', () => {
    downloadTextFile(
      'offer-compare-data.json',
      JSON.stringify(state, null, 2),
      'application/json;charset=utf-8'
    );
    showToast('已导出 JSON 配置文件');
  });

  // 导入 JSON
  document.getElementById('importJsonInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || !Array.isArray(parsed.offers) || parsed.offers.length === 0) {
        throw new Error('无效的 Offer 配置文件');
      }
      state = {
        ...createInitialState(),
        ...parsed,
        offers: parsed.offers.map((o, idx) =>
          createDefaultOffer({
            ...o,
            id: o.id || `offer-imp-${idx + 1}`,
          })
        ),
      };
      saveState();
      fullRender();
      showToast('已成功导入 Offer 配置');
    } catch {
      showToast('导入失败：请确认 JSON 文件格式正确');
    } finally {
      e.target.value = '';
    }
  });

  // 权重预设点击
  document.getElementById('weightPresetButtons')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-weight-preset]');
    if (!btn) return;
    const key = btn.dataset.weightPreset;
    const preset = WEIGHT_PRESETS[key];
    if (!preset) return;
    state.weightPresetKey = key;
    state.weights = { ...preset.weights };
    saveState();

    for (const dim of DIMENSIONS) {
      const slider = document.getElementById(`weight-${dim.key}`);
      if (slider) slider.value = String(state.weights[dim.key]);
    }
    updateComputedOutputs(getEvaluation());
  });

  // 权重滑块拖动（局部刷新，不重建 DOM）
  document.getElementById('weightSlidersGrid')?.addEventListener('input', (e) => {
    const input = e.target.closest('[data-weight-key]');
    if (!input) return;
    const key = input.dataset.weightKey;
    state.weightPresetKey = 'custom';
    state.weights[key] = Number(input.value) || 0;
    saveState();
    updateComputedOutputs(getEvaluation());
  });

  // Offer 卡片内的持续输入事件：绝不重建 Offer 卡片 DOM，确保不丢焦点
  const cardsGrid = document.getElementById('offerCardsGrid');
  cardsGrid?.addEventListener('input', (e) => {
    const input = e.target.closest('[data-offer-id][data-field]');
    if (!input) return;
    const { offerId, field } = input.dataset;
    const offer = state.offers.find((o) => o.id === offerId);
    if (!offer) return;

    if (field === 'name') {
      offer.name = input.value;
    } else {
      const num = Number(input.value);
      offer[field] = Number.isFinite(num) && num >= 0 ? num : 0;
      if (input.type === 'range') {
        const disp = document.querySelector(`[data-slider-display="${offerId}:${field}"]`);
        if (disp) disp.textContent = `${offer[field]} / 10`;
      }
    }

    state.scenarioKey = 'custom';
    saveState();
    updateComputedOutputs(getEvaluation(), offerId);
  });

  // Offer 卡片内城市参考填充下拉框
  cardsGrid?.addEventListener('change', (e) => {
    const select = e.target.closest('[data-action="apply-city"]');
    if (!select || !select.value) return;
    const offerId = select.dataset.offerId;
    const city = CITY_PRESETS[select.value];
    const offer = state.offers.find((o) => o.id === offerId);
    if (!city || !offer) return;

    const clampedSocial = Math.min(city.socialMax, Math.max(city.socialMin, offer.baseSalary));
    const clampedHousing = Math.min(city.housingMax, Math.max(city.housingMin, offer.baseSalary));

    offer.housingBase = clampedHousing;
    offer.housingPersonalRate = city.housingRate;
    offer.housingCompanyRate = city.housingRate;
    offer.pensionBase = clampedSocial;
    offer.pensionRate = city.pensionRate;
    offer.medicalBase = clampedSocial;
    offer.medicalRate = city.medicalRate;
    offer.maternityBase = clampedSocial;
    offer.maternityRate = city.maternityRate;
    offer.unemploymentBase = clampedSocial;
    offer.unemploymentRate = city.unemploymentRate;
    if (offer.monthlyLivingCost === 0) {
      offer.monthlyLivingCost = city.livingCost;
    }

    select.value = '';
    state.scenarioKey = 'custom';
    saveState();
    syncOfferInputsInPlace(offer);
    updateComputedOutputs(getEvaluation(), offerId);
    showToast(`已应用${city.label}（${city.note}）`);
  });

  // Offer 卡片内按钮操作
  cardsGrid?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, offerId, scheduleKey } = btn.dataset;
    const offer = state.offers.find((o) => o.id === offerId);
    if (!offer) return;

    if (action === 'sync-bases') {
      const salary = offer.baseSalary;
      offer.housingBase = salary;
      offer.pensionBase = salary;
      offer.medicalBase = salary;
      offer.maternityBase = salary;
      offer.unemploymentBase = salary;
      state.scenarioKey = 'custom';
      saveState();
      syncOfferInputsInPlace(offer);
      updateComputedOutputs(getEvaluation(), offerId);
      showToast(`${offer.name} 五险一金基数已同步为 ¥${salary.toLocaleString('zh-CN')}`);
      return;
    }

    if (action === 'apply-schedule') {
      const preset = SCHEDULE_PRESETS.find((s) => s.key === scheduleKey);
      if (!preset) return;
      offer.workDaysPerWeek = preset.workDaysPerWeek;
      offer.dailyWorkHours = preset.dailyWorkHours;
      offer.wlbSubjective = preset.wlbSubjective;
      state.scenarioKey = 'custom';
      saveState();
      syncOfferInputsInPlace(offer);
      updateComputedOutputs(getEvaluation(), offerId);
      return;
    }

    if (action === 'adopt-wlb') {
      const evaluation = getEvaluation();
      const targetItem = evaluation.offers.find((i) => i.offer.id === offerId);
      if (!targetItem) return;
      offer.wlbSubjective = Math.min(10, Math.max(1, Math.round(targetItem.financials.objectiveWlb)));
      state.scenarioKey = 'custom';
      saveState();
      syncOfferInputsInPlace(offer);
      updateComputedOutputs(getEvaluation(), offerId);
      showToast(`已采纳客观 WLB 参考分：${offer.wlbSubjective} / 10`);
      return;
    }

    if (action === 'duplicate-offer') {
      const copy = createDefaultOffer({
        ...offer,
        id: `offer-${Math.random().toString(36).slice(2, 8)}`,
        name: `${offer.name} 副本`,
      });
      const idx = state.offers.findIndex((o) => o.id === offerId);
      state.offers.splice(idx + 1, 0, copy);
      state.scenarioKey = 'custom';
      saveState();
      fullRender();
      showToast(`已复制 ${offer.name}`);
      return;
    }

    if (action === 'delete-offer') {
      if (state.offers.length <= 1) return;
      state.offers = state.offers.filter((o) => o.id !== offerId);
      state.scenarioKey = 'custom';
      saveState();
      fullRender();
      showToast(`已删除 ${offer.name}`);
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  fullRender();
  bindEvents();
});
