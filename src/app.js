import {
  DIMENSIONS,
  WEIGHT_PRESETS,
  evaluateOffers,
} from './scoring.js?v=20261214c';
import {
  CITY_PRESETS,
  OFFER_COLORS,
  SCHEDULE_PRESETS,
  createDefaultOffer,
  createInitialOffers,
} from './presets.js?v=20261214c';
import {
  renderCompStackChart,
  renderEfficiencyChart,
  renderGrowthProjectionChart,
  renderRadarChart,
} from './charts.js?v=20261214c';
import { projectOfferGrowth } from './tax.js?v=20261214c';

const STORAGE_KEY = 'offer-compare-state-v2';
const USER_DEFAULT_KEY = 'offer-compare-user-default-v1';

function clampProjectionYears(val) {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num)) return 10;
  return Math.min(30, Math.max(1, num));
}

function createInitialState() {
  return {
    weightPresetKey: 'balanced',
    weights: { ...WEIGHT_PRESETS.balanced.weights },
    equityTaxMode: 'separate',
    useLivingCost: false,
    useGrowthInScore: true,
    growthTaxBasis: 'afterTax',
    projectionYears: 10,
    offers: createInitialOffers(),
  };
}

function normalizeLoadedState(parsed) {
  if (!parsed || !Array.isArray(parsed.offers) || parsed.offers.length === 0) {
    return null;
  }
  const base = createInitialState();
  return {
    ...base,
    weightPresetKey: parsed.weightPresetKey || 'custom',
    weights: { ...base.weights, ...(parsed.weights || {}) },
    equityTaxMode: parsed.equityTaxMode === 'combined' ? 'combined' : 'separate',
    useLivingCost: Boolean(parsed.useLivingCost),
    useGrowthInScore:
      parsed.useGrowthInScore !== undefined ? Boolean(parsed.useGrowthInScore) : true,
    growthTaxBasis: parsed.growthTaxBasis === 'preTax' ? 'preTax' : 'afterTax',
    projectionYears: clampProjectionYears(parsed.projectionYears ?? 10),
    offers: parsed.offers.map((o, idx) => {
      const { raiseRatePer3Years: _legacyRaiseRate, ...cleanOffer } = o || {};
      return createDefaultOffer({
        ...cleanOffer,
        id: o.id || `offer-restored-${idx + 1}`,
        name: o.name || `Offer ${idx + 1}`,
      });
    }),
  };
}

function loadUserDefaultState() {
  try {
    const raw = localStorage.getItem(USER_DEFAULT_KEY);
    if (!raw) return null;
    return normalizeLoadedState(JSON.parse(raw));
  } catch {
    return null;
  }
}

function saveUserDefaultState(snapshot) {
  try {
    localStorage.setItem(USER_DEFAULT_KEY, JSON.stringify(snapshot));
  } catch {
    // 忽略无痕模式或存储受限错误
  }
}

function clearUserDefaultState() {
  try {
    localStorage.removeItem(USER_DEFAULT_KEY);
  } catch {
    // 忽略无痕模式或存储受限错误
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const normalized = normalizeLoadedState(JSON.parse(raw));
      if (normalized) return normalized;
    }
  } catch {
    // 忽略损坏数据，回退到个人默认或空白初始模板
  }
  return loadUserDefaultState() || createInitialState();
}

let state = loadState();
let toastTimer = null;
let latestProjections = [];
let pinnedChartYear = null;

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

function formatDecimal2(val) {
  return Number(val || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatNegDecimal2(val) {
  return `-${formatDecimal2(Math.abs(val || 0))}`;
}

function formatPosDecimal2(val) {
  return `+${formatDecimal2(Math.abs(val || 0))}`;
}

function nextOfferName() {
  const existing = new Set(state.offers.map((o) => o.name));
  let idx = state.offers.length + 1;
  while (existing.has(`Offer ${idx}`)) idx += 1;
  return `Offer ${idx}`;
}

function renderToolbar() {
  const equitySelect = document.getElementById('equityTaxModeSelect');
  if (equitySelect) {
    equitySelect.value = state.equityTaxMode;
  }
  const growthToggle = document.getElementById('useGrowthInScoreToggle');
  if (growthToggle) {
    growthToggle.checked = state.useGrowthInScore;
  }
  const livingToggle = document.getElementById('useLivingCostToggle');
  if (livingToggle) {
    livingToggle.checked = state.useLivingCost;
  }
  const hasUserDefault = Boolean(loadUserDefaultState());
  const resetBtn = document.getElementById('resetBtn');
  if (resetBtn) {
    resetBtn.textContent = hasUserDefault ? '恢复我的默认' : '重置默认';
  }
  const clearDefaultBtn = document.getElementById('clearDefaultBtn');
  if (clearDefaultBtn) {
    clearDefaultBtn.hidden = !hasUserDefault;
  }
}

function renderQuickVerdictBar(evaluation) {
  const bar = document.getElementById('quickVerdictBar');
  if (!bar) return;

  const winner = evaluation.winner;
  const runnerUp = evaluation.runnerUp;
  const years = evaluation.scoringYears || 1;
  if (!winner) {
    bar.innerHTML = '<span>请至少保留一份 Offer 进行对比。</span>';
    return;
  }

  if (!runnerUp) {
    bar.innerHTML = `
      <div class="quick-verdict-main">
        <span class="badge">单份基线</span>
        <strong>${escapeHtml(winner.offer.name)}</strong>
      </div>
      <div class="quick-verdict-metrics">
        <span>税后年收入(含公积金)：<strong class="tabular">${formatDecimal2(winner.financials.annualNetTotal)}</strong></span>
        <span>含通勤时薪：<strong class="tabular">¥${winner.financials.hourlyRateWithCommute.toFixed(1)}/h</strong></span>
      </div>
    `;
    return;
  }

  const metricDiff = winner.incomeMetric - runnerUp.incomeMetric;
  const allMetricEqual = evaluation.offers.every(
    (i) => Math.abs(i.incomeMetric - winner.incomeMetric) < 0.01
  );

  if (allMetricEqual && evaluation.scoreGap < 0.1) {
    bar.innerHTML = `
      <div class="quick-verdict-main">
        <span class="badge tier-close">基准一致</span>
        <span>当前各 Offer 收益、涨薪与评分一致（首年税后年收入均 <strong class="tabular">¥${formatDecimal2(winner.financials.annualNetTotal)}</strong>），修改任意薪资或每 3 年涨薪金额即可实时对比差距</span>
      </div>
    `;
    return;
  }

  const diffSign = metricDiff >= 0 ? '+' : '-';
  const diffLabel = years > 1 ? `${years}年累计薪资差` : '税后年收入差';
  const hourlyLabel = years > 1 ? `${years}年均时薪` : '含通勤时薪';
  bar.innerHTML = `
    <div class="quick-verdict-main">
      <span class="badge ${evaluation.confidenceTier === '明确推荐' ? 'tier-strong' : evaluation.confidenceTier === '综合略优' ? 'tier-slight' : 'tier-close'}">${escapeHtml(evaluation.confidenceTier)}</span>
      <span>当前推荐：<strong>${escapeHtml(winner.offer.name)}</strong>（<span class="tabular">${winner.totalScore.toFixed(1)}</span> 分 vs ${escapeHtml(runnerUp.offer.name)} <span class="tabular">${runnerUp.totalScore.toFixed(1)}</span> 分）</span>
    </div>
    <div class="quick-verdict-metrics">
      <span>${diffLabel}：<strong class="tabular">${diffSign}¥${formatDecimal2(Math.abs(metricDiff))}</strong></span>
      <span>${hourlyLabel}：<strong class="tabular">¥${winner.hourlyMetric.toFixed(1)}/h</strong> vs ¥${runnerUp.hourlyMetric.toFixed(1)}/h</span>
    </div>
  `;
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

function renderInlineField(offerId, field, label, value, unit, step = '1') {
  const inputId = `field-${offerId}-${field}`;
  return `
    <div class="inline-field-row">
      <label for="${inputId}">${escapeHtml(label)}</label>
      <input
        id="${inputId}"
        type="number"
        min="0"
        step="${step}"
        value="${value}"
        data-offer-id="${offerId}"
        data-field="${field}"
      />
      <span class="inline-unit">${escapeHtml(unit)}</span>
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

function ledgerRow(label, valueText, rowClass = '') {
  return `
    <div class="ledger-row ${rowClass}">
      <span class="ledger-label">${escapeHtml(label)}</span>
      <span class="ledger-val tabular">${escapeHtml(valueText)}</span>
    </div>
  `;
}

function buildAnnualLedgerMarkup(item, evaluation) {
  const f = item.financials;
  const o = item.offer;
  const items = evaluation.offers || [];

  let diffBadge = '';
  if (items.length > 1) {
    const others = items.filter((other) => other.offer.id !== o.id);
    const maxOtherNet = Math.max(...others.map((other) => other.financials.annualNetTotal));
    const minOtherNet = Math.min(...others.map((other) => other.financials.annualNetTotal));
    const bestOverall = Math.max(...items.map((x) => x.financials.annualNetTotal));

    if (Math.abs(f.annualNetTotal - bestOverall) < 0.01 && f.annualNetTotal - minOtherNet >= 1) {
      const lead = f.annualNetTotal - maxOtherNet;
      if (lead >= 1) {
        diffBadge = `<span class="ledger-diff-pill is-up tabular">领先 +¥${formatMoney(lead).slice(1)}</span>`;
      } else {
        diffBadge = `<span class="ledger-diff-pill is-up">并列最高</span>`;
      }
    } else if (bestOverall - f.annualNetTotal >= 1) {
      diffBadge = `<span class="ledger-diff-pill is-down tabular">差最高 -¥${formatMoney(bestOverall - f.annualNetTotal).slice(1)}</span>`;
    } else {
      diffBadge = `<span class="ledger-diff-pill is-even">持平</span>`;
    }
  }

  return `
    <div class="ledger-head">
      <h3 class="ledger-title">计算结果（年度）</h3>
      ${diffBadge}
    </div>
    <div class="ledger-rows">
      ${ledgerRow('月薪 × 12', formatDecimal2(f.annualBaseSalary))}
      ${ledgerRow('年终奖(单独计税)', formatDecimal2(o.bonusSeparate))}
      ${ledgerRow('年终奖(并入工资)', formatDecimal2(o.bonusCombined))}
      ${ledgerRow('期权回购(年)', formatDecimal2(o.equityBuyback))}
      ${ledgerRow('签字费', formatDecimal2(o.signOnBonus))}
      ${f.annualAllowance > 0 ? ledgerRow('月度补贴 × 12', formatDecimal2(f.annualAllowance)) : ''}
      ${ledgerRow('公积金(公司/年)', formatDecimal2(f.annualCompanyHousing))}
      ${ledgerRow('税前总收入', formatDecimal2(f.grossTotalPackage), 'is-accent-red')}

      ${ledgerRow('养老保险(个人/年)', formatNegDecimal2(f.annualPension), 'is-section-break')}
      ${ledgerRow('医疗保险(个人/年)', formatNegDecimal2(f.annualMedical))}
      ${ledgerRow('生育保险(个人/年)', formatNegDecimal2(f.annualMaternity))}
      ${ledgerRow('失业保险(个人/年)', formatNegDecimal2(f.annualUnemployment))}
      ${ledgerRow('公积金(个人/年)', formatNegDecimal2(f.annualPersonalHousing))}
      ${ledgerRow('综合所得应纳税额', formatDecimal2(f.taxableComprehensiveIncome))}
      ${ledgerRow('工资个税', formatNegDecimal2(f.comprehensiveTax))}
      ${ledgerRow('年终奖个税(单独)', formatNegDecimal2(f.separateBonusTax))}
      ${f.equityTax > 0 ? ledgerRow('期权个税(单独)', formatNegDecimal2(f.equityTax)) : ''}
      ${ledgerRow('个税合计', formatNegDecimal2(f.totalTax), 'is-accent-red')}
      ${ledgerRow('公积金到账(个人+公司)', formatPosDecimal2(f.annualBilateralHousing), 'is-accent-green')}
    </div>
    <div class="ledger-total-bar">
      <span class="ledger-total-label">税后年收入(含公积金)</span>
      <span class="ledger-total-val tabular">${formatDecimal2(f.annualNetTotal)}</span>
    </div>
  `;
}

function buildExtraKpiMarkup(item) {
  const f = item.financials;
  return `
    <div class="extra-kpi">
      <div class="extra-kpi-label">税后现金到手</div>
      <div class="extra-kpi-val tabular">${formatMoney(f.annualAfterTaxCash)}</div>
    </div>
    <div class="extra-kpi">
      <div class="extra-kpi-label">含通勤真实时薪</div>
      <div class="extra-kpi-val tabular">¥${f.hourlyRateWithCommute.toFixed(1)}/h</div>
    </div>
    <div class="extra-kpi">
      <div class="extra-kpi-label">综合决策评分</div>
      <div class="extra-kpi-val tabular">${item.totalScore.toFixed(1)} 分（#${item.rank}）</div>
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

function getOfferProjections(evaluation) {
  return evaluation.offers.map((item, idx) => ({
    offer: item.offer,
    colorIndex: idx,
    projection: projectOfferGrowth(item.offer, {
      years: state.projectionYears,
      equityTaxMode: state.equityTaxMode,
    }),
  }));
}

function getGrowthBasisMeta() {
  if (state.growthTaxBasis === 'preTax') {
    return {
      isPreTax: true,
      annualKey: 'grossTotalPackage',
      assetKey: 'cumulativeGrossTotal',
      annualCol: '税前年薪',
      assetCol: '累计税前薪资',
      annualCard: '税前年薪(含公司公积金)',
      assetCard: '累计税前薪资',
      bannerAsset: '累计税前薪资（含公司公积金）',
      basisHint: '税前年薪与累计税前薪资',
    };
  }
  return {
    isPreTax: false,
    annualKey: 'annualNetTotal',
    assetKey: state.useLivingCost ? 'cumulativeNetAssets' : 'cumulativeNetTotal',
    annualCol: '税后年薪',
    assetCol: state.useLivingCost ? '扣消费净薪资' : '累计薪资',
    annualCard: '税后年薪(含公积金)',
    assetCard: state.useLivingCost ? '扣消费累计净薪资' : '累计税后薪资',
    bannerAsset: state.useLivingCost ? '扣生活成本累计净薪资' : '累计税后薪资（含双边公积金）',
    basisHint: '税后年薪与累计薪资',
  };
}

function buildCardProjectionSummaryMarkup(projection, isDetailsOpen = false) {
  const years = projection.years;
  const meta = getGrowthBasisMeta();
  const finalAnnual = projection.finalYear[meta.annualKey];
  const finalAssets = projection.finalYear[meta.assetKey];

  const yearlyRows = projection.timeline
    .map((t) => {
      const annualVal = t[meta.annualKey];
      const assetVal = t[meta.assetKey];
      return `
        <div class="mini-yearly-row">
          <span class="mini-yearly-yr">第 ${t.year} 年</span>
          <span class="mini-yearly-val tabular">${meta.isPreTax ? '税前' : '年薪'} ${formatMoney(annualVal)}</span>
          <span class="mini-yearly-asset tabular">累计 ${formatMoney(assetVal)}</span>
        </div>
      `;
    })
    .join('');

  return `
    <div class="projection-mini-kpis">
      <div class="projection-mini-kpi">
        <div class="extra-kpi-label">第 ${years} 年${escapeHtml(meta.annualCard)}</div>
        <div class="extra-kpi-val tabular">${formatMoney(finalAnnual)}</div>
      </div>
      <div class="projection-mini-kpi">
        <div class="extra-kpi-label">${years} 年${escapeHtml(meta.assetCard)}</div>
        <div class="extra-kpi-val tabular">${formatMoney(finalAssets)}</div>
      </div>
    </div>
    <details class="mini-yearly-details" ${isDetailsOpen ? 'open' : ''}>
      <summary>查看第 1–${years} 年逐年明细（${meta.isPreTax ? '税前' : '税后'}）</summary>
      <div class="mini-yearly-list">
        ${yearlyRows}
      </div>
    </details>
  `;
}

function renderOfferCards(evaluation) {
  const grid = document.getElementById('offerCardsGrid');
  if (!grid) return;

  const canDelete = state.offers.length > 1;

  grid.innerHTML = evaluation.offers
    .map((item, idx) => {
      const o = item.offer;
      const color = OFFER_COLORS[idx % OFFER_COLORS.length];
      const cityOptions = Object.values(CITY_PRESETS)
        .map(
          (c) =>
            `<option value="${c.key}" ${o.cityKey === c.key ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
        )
        .join('');
      const projection = projectOfferGrowth(o, {
        years: state.projectionYears,
        equityTaxMode: state.equityTaxMode,
      });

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
                ? `<button type="button" class="btn-icon-close" data-action="delete-offer" data-offer-id="${o.id}" aria-label="删除 ${escapeHtml(o.name)}" title="删除 Offer">×</button>`
                : ''
            }
          </div>
        </div>

        <section class="card-group">
          <div class="card-group-head">
            <h3 class="card-group-title">基本薪资</h3>
            <div class="sub-panel-tools">
              <button type="button" class="btn btn-xs btn-secondary" data-action="sync-bases" data-offer-id="${o.id}">基数同步月薪</button>
              <select class="city-select ${o.cityKey ? 'is-selected' : ''}" aria-label="填充城市五险一金参考基数" data-action="apply-city" data-offer-id="${o.id}">
                <option value="">城市参考…</option>
                ${cityOptions}
              </select>
            </div>
          </div>
          <div class="inline-fields-list">
            ${renderInlineField(o.id, 'baseSalary', '基础月薪', o.baseSalary, '元/月', '500')}
          </div>
        </section>

        <section class="card-group">
          <div class="card-group-head">
            <h3 class="card-group-title">公积金</h3>
          </div>
          <div class="inline-fields-list">
            ${renderInlineField(o.id, 'housingBase', '缴纳基数', o.housingBase, '元', '500')}
            ${renderInlineField(o.id, 'housingPersonalRate', '个人比例', o.housingPersonalRate, '%', '0.5')}
            ${renderInlineField(o.id, 'housingCompanyRate', '公司比例', o.housingCompanyRate, '%', '0.5')}
          </div>
        </section>

        <section class="card-group">
          <div class="card-group-head">
            <h3 class="card-group-title">社保</h3>
          </div>
          <div class="inline-fields-list">
            ${renderInlineField(o.id, 'pensionBase', '养老保险基数', o.pensionBase, '元', '500')}
            ${renderInlineField(o.id, 'pensionRate', '养老保险比例', o.pensionRate, '%', '0.5')}
            ${renderInlineField(o.id, 'medicalBase', '医疗保险基数', o.medicalBase, '元', '500')}
            ${renderInlineField(o.id, 'medicalRate', '医疗保险比例', o.medicalRate, '%', '0.5')}
            ${renderInlineField(o.id, 'maternityBase', '生育保险基数', o.maternityBase, '元', '500')}
            ${renderInlineField(o.id, 'maternityRate', '生育保险比例', o.maternityRate, '%', '0.5')}
            ${renderInlineField(o.id, 'unemploymentBase', '失业保险基数', o.unemploymentBase, '元', '500')}
            ${renderInlineField(o.id, 'unemploymentRate', '失业保险比例', o.unemploymentRate, '%', '0.1')}
          </div>
        </section>

        <section class="card-group">
          <div class="card-group-head">
            <h3 class="card-group-title">年终奖 & 其他</h3>
          </div>
          <div class="inline-fields-list">
            ${renderInlineField(o.id, 'bonusSeparate', '年终奖(单独计税)', o.bonusSeparate, '元/年', '1000')}
            ${renderInlineField(o.id, 'bonusCombined', '年终奖(并入工资)', o.bonusCombined, '元/年', '1000')}
            ${renderInlineField(o.id, 'equityBuyback', '期权回购(年)', o.equityBuyback, '元/年', '1000')}
            ${renderInlineField(o.id, 'signOnBonus', '当年签字费', o.signOnBonus, '元', '1000')}
          </div>
        </section>

        <!-- 对照截图中的核心年度计算结果账单 -->
        <section class="annual-ledger" data-card-ledger="${o.id}">
          ${buildAnnualLedgerMarkup(item, evaluation)}
        </section>

        <div class="extra-kpi-strip" data-card-extra-kpi="${o.id}">
          ${buildExtraKpiMarkup(item)}
        </div>

        <section class="projection-mini-box">
          <div class="projection-mini-head">
            <h3 class="sub-panel-title">未来涨薪与累计薪资预期</h3>
            <span class="annualized-hint tabular" data-annualized-hint="${o.id}">折合每年 +${formatMoney(projection.annualRaiseAmount)}</span>
          </div>
          <div class="inline-fields-list">
            ${renderInlineField(o.id, 'raiseAmountPer3Years', '平均每3年涨薪', o.raiseAmountPer3Years, '元/年', '5000')}
          </div>
          <div data-card-projection="${o.id}">
            ${buildCardProjectionSummaryMarkup(projection)}
          </div>
        </section>

        <div class="card-warnings" data-card-warnings="${o.id}">
          ${buildWarningsMarkup(item)}
        </div>

        <details class="sub-panel">
          <summary>补充津贴、专项扣除与生活成本</summary>
          <div class="inline-fields-list">
            ${renderInlineField(o.id, 'monthlyAllowance', '月度补贴(餐/房/交通)', o.monthlyAllowance, '元/月', '100')}
            ${renderInlineField(o.id, 'specialDeduction', '专项附加扣除', o.specialDeduction, '元/月', '100')}
            ${renderInlineField(o.id, 'monthlyLivingCost', '当地月均生活成本', o.monthlyLivingCost, '元/月', '500')}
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
          <div class="inline-fields-list">
            ${renderInlineField(o.id, 'workDaysPerWeek', '每周工作天数', o.workDaysPerWeek, '天', '0.5')}
            ${renderInlineField(o.id, 'dailyWorkHours', '日均工作时长', o.dailyWorkHours, '小时', '0.5')}
            ${renderInlineField(o.id, 'commuteMinutesOneWay', '单程通勤时间', o.commuteMinutesOneWay, '分钟', '5')}
            ${renderInlineField(o.id, 'annualLeaveDays', '年假天数', o.annualLeaveDays, '天/年', '1')}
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
      <p class="verdict-subtitle">${escapeHtml(evaluation.confidenceDetail)}（评分口径：${evaluation.scoringYears > 1 ? `已计入未来 ${evaluation.scoringYears} 年涨薪与累计薪资` : '仅按首年收益'}）</p>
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
    { label: '税前总收入（含公司公积金）', get: (i) => i.financials.grossTotalPackage, fmt: formatDecimal2, best: 'max' },
    { label: '税后现金到手', get: (i) => i.financials.annualAfterTaxCash, fmt: formatDecimal2, best: 'max' },
    { label: '公积金到账（个人+公司）', get: (i) => i.financials.annualBilateralHousing, fmt: formatDecimal2, best: 'max' },
    { label: '税后年收入（含公积金）', get: (i) => i.financials.annualNetTotal, fmt: formatDecimal2, best: 'max' },
    ...(evaluation.scoringYears > 1
      ? [
          {
            label: `未来 ${evaluation.scoringYears} 年累计薪资`,
            get: (i) =>
              evaluation.useLivingCost
                ? i.projection.finalYear.cumulativeNetAssets
                : i.projection.finalYear.cumulativeNetTotal,
            fmt: formatDecimal2,
            best: 'max',
          },
          {
            label: `未来 ${evaluation.scoringYears} 年均含通勤时薪`,
            get: (i) => i.hourlyMetric,
            fmt: (v) => `¥${v.toFixed(1)}/h`,
            best: 'max',
          },
        ]
      : []),
    { label: '次年常态净收益（剔除签字费）', get: (i) => i.financials.steadyStateNetTotal, fmt: formatDecimal2, best: 'max' },
    { label: '扣除生活成本年净结余', get: (i) => i.financials.annualNetSavings, fmt: formatDecimal2, best: 'max' },
    { group: '五险一金与个税明细' },
    { label: '养老保险(个人/年)', get: (i) => i.financials.annualPension, fmt: formatDecimal2, best: null },
    { label: '医疗保险(个人/年)', get: (i) => i.financials.annualMedical, fmt: formatDecimal2, best: null },
    { label: '生育保险(个人/年)', get: (i) => i.financials.annualMaternity, fmt: formatDecimal2, best: null },
    { label: '失业保险(个人/年)', get: (i) => i.financials.annualUnemployment, fmt: formatDecimal2, best: null },
    { label: '公积金(个人/年)', get: (i) => i.financials.annualPersonalHousing, fmt: formatDecimal2, best: null },
    { label: '综合所得应纳税额', get: (i) => i.financials.taxableComprehensiveIncome, fmt: formatDecimal2, best: null },
    { label: '个税合计', get: (i) => i.financials.totalTax, fmt: formatDecimal2, best: 'min' },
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

function updateGrowthChartInteraction(year) {
  const container = document.getElementById('growthChartContainer');
  const readout = document.getElementById('growthHoverReadout');
  if (!container || !readout) return;

  const meta = getGrowthBasisMeta();
  const hoverLines = container.querySelectorAll('[data-hover-line]');
  const allDots = container.querySelectorAll('[data-dot-year]');

  if (!year || latestProjections.length === 0) {
    for (const line of hoverLines) line.setAttribute('hidden', '');
    for (const dot of allDots) {
      dot.classList.remove('is-active-dot');
      const baseR = dot.getAttribute('data-base-r') || '3.2';
      dot.setAttribute('r', baseR);
    }
    const years = state.projectionYears;
    readout.innerHTML = `将鼠标悬停或点击图表任意年份，查看对应年份的精确${meta.basisHint}（下方明细表同步列出第 1–${years} 年全部数值）`;
    return;
  }

  const hitCol = container.querySelector(`[data-chart-year="${year}"]`);
  const xPos = hitCol?.getAttribute('data-x');

  if (xPos) {
    for (const line of hoverLines) {
      line.setAttribute('x1', xPos);
      line.setAttribute('x2', xPos);
      line.removeAttribute('hidden');
    }
  }

  for (const dot of allDots) {
    const isTarget = Number(dot.dataset.dotYear) === year;
    dot.classList.toggle('is-active-dot', isTarget);
    dot.setAttribute('r', isTarget ? '5.5' : dot.getAttribute('data-base-r') || '3.2');
  }

  const itemsHtml = latestProjections
    .map((entry, idx) => {
      const t = entry.projection.timeline[year - 1];
      if (!t) return '';
      const color = OFFER_COLORS[idx % OFFER_COLORS.length];
      return `
        <span class="readout-item">
          <i class="legend-dot" style="background:${color}"></i>
          <strong>${escapeHtml(entry.offer.name)}</strong>：${meta.annualCol} <strong class="tabular">${formatMoney(t[meta.annualKey])}</strong> · 累计 <strong class="tabular">${formatMoney(t[meta.assetKey])}</strong>
        </span>
      `;
    })
    .join('');

  readout.innerHTML = `<span class="readout-year">第 ${year} 年（${meta.isPreTax ? '税前' : '税后'}）</span>${itemsHtml}`;
}

function renderGrowthProjectionPanel(evaluation) {
  const projections = getOfferProjections(evaluation);
  latestProjections = projections;
  const years = state.projectionYears;
  if (pinnedChartYear && pinnedChartYear > years) pinnedChartYear = years;
  const meta = getGrowthBasisMeta();
  const { annualKey, assetKey, bannerAsset: assetLabel } = meta;

  // 更新税前/税后切换与年限按钮激活态及输入框（不抢占焦点）
  const basisPills = document.querySelectorAll('[data-growth-basis]');
  for (const btn of basisPills) {
    btn.classList.toggle('is-active', btn.dataset.growthBasis === state.growthTaxBasis);
  }
  const pills = document.querySelectorAll('[data-horizon-years]');
  for (const btn of pills) {
    btn.classList.toggle('is-active', Number(btn.dataset.horizonYears) === years);
  }
  const yearsInput = document.getElementById('projectionYearsInput');
  if (yearsInput && document.activeElement !== yearsInput) {
    yearsInput.value = String(years);
  }

  // 更新每张卡片内的小推演摘要与折合每年涨薪（保留逐年明细展开状态）
  for (const entry of projections) {
    const id = entry.offer.id;
    const hintEl = document.querySelector(`[data-annualized-hint="${id}"]`);
    if (hintEl) {
      hintEl.textContent = `折合每年 +${formatMoney(entry.projection.annualRaiseAmount)}`;
    }
    const summaryEl = document.querySelector(`[data-card-projection="${id}"]`);
    if (summaryEl) {
      const wasOpen = Boolean(summaryEl.querySelector('.mini-yearly-details')?.open);
      summaryEl.innerHTML = buildCardProjectionSummaryMarkup(entry.projection, wasOpen);
    }
  }

  // 生成多年度洞见横幅（含反超年份检测）
  const banner = document.getElementById('growthInsightBanner');
  if (banner && projections.length > 0) {
    const sortedEnd = [...projections].sort(
      (a, b) => b.projection.finalYear[assetKey] - a.projection.finalYear[assetKey]
    );
    const sortedY1 = [...projections].sort(
      (a, b) => b.projection.year1[assetKey] - a.projection.year1[assetKey]
    );
    const leaderEnd = sortedEnd[0];
    const endAsset = leaderEnd.projection.finalYear[assetKey];

    if (projections.length === 1) {
      banner.innerHTML = `按每 3 年涨薪 <strong>+${formatMoney(leaderEnd.projection.raiseAmountPer3Years)}</strong> 推演：第 <strong>${years}</strong> 年${meta.annualCol}将达 <strong class="tabular">${formatMoney(leaderEnd.projection.finalYear[annualKey])}</strong>，${years} 年${assetLabel}约 <strong class="tabular">${formatMoney(endAsset)}</strong>。`;
    } else {
      const runnerEnd = sortedEnd[1];
      const gap = endAsset - runnerEnd.projection.finalYear[assetKey];
      const allSame = Math.abs(gap) < 1;

      if (allSame) {
        banner.innerHTML = `当前各 Offer 在 <strong>${years}</strong> 年周期内${assetLabel}完全一致（均约 <strong class="tabular">${formatMoney(endAsset)}</strong>），试着调高其中一方的「平均每3年涨薪」金额观察差距变化。`;
      } else {
        let crossoverText = '';
        if (leaderEnd.offer.id !== sortedY1[0].offer.id) {
          const crossYear = leaderEnd.projection.timeline.find(
            (t, idx) => t[assetKey] > sortedY1[0].projection.timeline[idx][assetKey]
          )?.year;
          if (crossYear) {
            crossoverText = `（前期由 ${escapeHtml(sortedY1[0].offer.name)} 领先，但 ${escapeHtml(leaderEnd.offer.name)} 将在<strong>第 ${crossYear} 年</strong>累计反超！）`;
          }
        }
        banner.innerHTML = `未来 <strong>${years}</strong> 年${assetLabel}最高：<strong>${escapeHtml(leaderEnd.offer.name)}</strong>（累计 <strong class="tabular">${formatMoney(endAsset)}</strong>，领先第 2 名 ${escapeHtml(runnerEnd.offer.name)} <strong class="tabular">+${formatMoney(gap)}</strong>）${crossoverText}`;
      }
    }
  }

  // 渲染双趋势 SVG 图
  const chartHost = document.getElementById('growthChartContainer');
  if (chartHost) {
    chartHost.innerHTML = renderGrowthProjectionChart(projections, {
      useLivingCost: state.useLivingCost,
      growthTaxBasis: state.growthTaxBasis,
    });
    if (pinnedChartYear) {
      updateGrowthChartInteraction(pinnedChartYear);
    }
  }

  // 渲染第 1 至第 N 年全部逐年明细表
  const table = document.getElementById('growthMilestoneTable');
  if (table && projections.length > 0) {
    const allYears = Array.from({ length: years }, (_, idx) => idx + 1);
    const headCols = projections
      .map(
        (p) =>
          `<th>${escapeHtml(p.offer.name)} ${meta.annualCol}</th><th>${escapeHtml(p.offer.name)} ${meta.assetCol}</th>`
      )
      .join('');

    const rowsHtml = allYears
      .map((yr) => {
        const entries = projections.map((p) => p.projection.timeline[yr - 1]);
        const maxAnnual = Math.max(...entries.map((e) => e[annualKey]));
        const maxAsset = Math.max(...entries.map((e) => e[assetKey]));
        const allAnnualEqual = entries.every((e) => Math.abs(e[annualKey] - maxAnnual) < 1);
        const allAssetEqual = entries.every((e) => Math.abs(e[assetKey] - maxAsset) < 1);

        const cells = entries
          .map((e) => {
            const bestAnn =
              entries.length > 1 && !allAnnualEqual && Math.abs(e[annualKey] - maxAnnual) < 1;
            const bestAst =
              entries.length > 1 && !allAssetEqual && Math.abs(e[assetKey] - maxAsset) < 1;
            return `
              <td class="tabular ${bestAnn ? 'is-best' : ''}">${formatMoney(e[annualKey])}</td>
              <td class="tabular ${bestAst ? 'is-best' : ''}">${formatMoney(e[assetKey])}</td>
            `;
          })
          .join('');
        return `<tr><td>第 ${yr} 年</td>${cells}</tr>`;
      })
      .join('');

    table.innerHTML = `
      <thead>
        <tr>
          <th>年份</th>
          ${headCols}
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    `;
  }

  return projections;
}

/**
 * 局部更新计算产物（不重建 Offer 卡片输入 DOM，保证持续输入绝不丢失焦点）
 */
function updateComputedOutputs(evaluation) {
  for (const item of evaluation.offers) {
    const id = item.offer.id;
    const ledgerEl = document.querySelector(`[data-card-ledger="${id}"]`);
    if (ledgerEl) ledgerEl.innerHTML = buildAnnualLedgerMarkup(item, evaluation);

    const kpiEl = document.querySelector(`[data-card-extra-kpi="${id}"]`);
    if (kpiEl) kpiEl.innerHTML = buildExtraKpiMarkup(item);

    const warnEl = document.querySelector(`[data-card-warnings="${id}"]`);
    if (warnEl) warnEl.innerHTML = buildWarningsMarkup(item);

    const wlbEl = document.querySelector(`[data-wlb-hint="${id}"]`);
    if (wlbEl) wlbEl.innerHTML = buildWlbHintMarkup(item);
  }

  updateWeightPercentagesOnly(evaluation);
  renderQuickVerdictBar(evaluation);
  renderGrowthProjectionPanel(evaluation);
  renderVerdict(evaluation);
  renderCharts(evaluation);
  renderMatrixTable(evaluation);
}

function getEvaluation() {
  return evaluateOffers(state.offers, {
    weights: state.weights,
    equityTaxMode: state.equityTaxMode,
    useLivingCost: state.useLivingCost,
    projectionYears: state.useGrowthInScore ? state.projectionYears : 1,
  });
}

function fullRender() {
  const evaluation = getEvaluation();
  renderToolbar();
  renderQuickVerdictBar(evaluation);
  renderWeightControls(evaluation);
  renderOfferCards(evaluation);
  renderGrowthProjectionPanel(evaluation);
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
  lines.push(
    `- **当前首选推荐**：${evaluation.winner ? `${evaluation.winner.offer.name}（${evaluation.winner.totalScore.toFixed(1)} 分 · ${evaluation.confidenceTier}）` : '无'}`
  );
  lines.push(`- **期权计税模式**：${state.equityTaxMode === 'separate' ? '单独计税' : '并入综合所得'}`);
  lines.push(
    `- **评分周期**：${evaluation.scoringYears > 1 ? `计入未来 ${evaluation.scoringYears} 年涨薪与累计薪资` : '仅按首年收益'}`
  );
  lines.push(
    `- **生活成本开关**：${state.useLivingCost ? '按扣除生活成本净结余评分' : '按年度综合净收益评分'}`
  );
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
  lines.push('| Offer | 综合评分 | 税后年收入(含公积金) | 税后现金到手 | 个税合计 | 每周投入工时 | 含通勤真实时薪 |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const item of evaluation.ranked) {
    const f = item.financials;
    lines.push(
      `| ${item.offer.name} | ${item.totalScore.toFixed(1)} | ${formatDecimal2(f.annualNetTotal)} | ${formatDecimal2(f.annualAfterTaxCash)} | ${formatDecimal2(f.totalTax)} | ${f.weeklyTotalHours.toFixed(1)}h | ¥${f.hourlyRateWithCommute.toFixed(1)}/h |`
    );
  }
  lines.push('');
  const projections = getOfferProjections(evaluation);
  const meta = getGrowthBasisMeta();
  lines.push(`## 未来 ${state.projectionYears} 年逐年年薪与累计薪资推演（${meta.isPreTax ? '税前' : '税后'}口径）`);
  lines.push('');
  const headerOffers = projections
    .map((p) => `${p.offer.name} ${meta.annualCol} | ${p.offer.name} ${meta.assetCol}`)
    .join(' | ');
  const alignCols = projections.map(() => '---: | ---:').join(' | ');
  lines.push(`| 年份 | ${headerOffers} |`);
  lines.push(`| --- | ${alignCols} |`);
  for (let yr = 1; yr <= state.projectionYears; yr += 1) {
    const cols = projections
      .map((p) => {
        const t = p.projection.timeline[yr - 1];
        return `${formatMoney(t[meta.annualKey])} | ${formatMoney(t[meta.assetKey])}`;
      })
      .join(' | ');
    lines.push(`| 第 ${yr} 年 | ${cols} |`);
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
  // 期权计税模式
  document.getElementById('equityTaxModeSelect')?.addEventListener('change', (e) => {
    state.equityTaxMode = e.target.value === 'combined' ? 'combined' : 'separate';
    saveState();
    updateComputedOutputs(getEvaluation());
  });

  // 综合评分是否计入未来涨薪开关
  document.getElementById('useGrowthInScoreToggle')?.addEventListener('change', (e) => {
    state.useGrowthInScore = Boolean(e.target.checked);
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
    saveState();
    fullRender();
    showToast(`已添加 ${newOffer.name}`);
  });

  // 存为我的默认（仅存本地浏览器）
  document.getElementById('saveDefaultBtn')?.addEventListener('click', () => {
    saveUserDefaultState(state);
    renderToolbar();
    showToast('已存为我的默认模板（仅保存在当前浏览器本地）');
  });

  // 恢复我的默认 / 重置默认
  document.getElementById('resetBtn')?.addEventListener('click', () => {
    const userDefault = loadUserDefaultState();
    if (userDefault) {
      state = userDefault;
      saveState();
      fullRender();
      showToast('已恢复为你保存的默认 Offer 配置');
      return;
    }
    state = createInitialState();
    saveState();
    fullRender();
    showToast('已重置为默认空白对比（Offer 1 / Offer 2）');
  });

  // 清除个人默认并恢复初始空白
  document.getElementById('clearDefaultBtn')?.addEventListener('click', () => {
    clearUserDefaultState();
    state = createInitialState();
    saveState();
    fullRender();
    showToast('已清除个人默认并恢复初始空白模板');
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

  // 推演口径切换（税后 / 税前）
  document.getElementById('growthBasisPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-growth-basis]');
    if (!btn) return;
    state.growthTaxBasis = btn.dataset.growthBasis === 'preTax' ? 'preTax' : 'afterTax';
    saveState();
    updateComputedOutputs(getEvaluation());
  });

  // 推演年限快捷按钮与自定义输入
  document.getElementById('horizonPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-horizon-years]');
    if (!btn) return;
    state.projectionYears = clampProjectionYears(btn.dataset.horizonYears);
    saveState();
    updateComputedOutputs(getEvaluation());
  });

  document.getElementById('projectionYearsInput')?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (!Number.isFinite(val) || val < 1) return;
    state.projectionYears = clampProjectionYears(val);
    saveState();
    updateComputedOutputs(getEvaluation());
  });

  // 多年趋势图表悬停 / 点击逐年读数联动
  const growthChartHost = document.getElementById('growthChartContainer');
  growthChartHost?.addEventListener('mousemove', (e) => {
    const col = e.target.closest('[data-chart-year]');
    if (!col) return;
    const yr = Number(col.dataset.chartYear);
    if (yr) updateGrowthChartInteraction(yr);
  });

  growthChartHost?.addEventListener('click', (e) => {
    const col = e.target.closest('[data-chart-year]');
    if (!col) return;
    const yr = Number(col.dataset.chartYear);
    if (!yr) return;
    pinnedChartYear = pinnedChartYear === yr ? null : yr;
    updateGrowthChartInteraction(pinnedChartYear ?? yr);
  });

  growthChartHost?.addEventListener('mouseleave', () => {
    updateGrowthChartInteraction(pinnedChartYear);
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

  // 权重滑块拖动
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

    saveState();
    updateComputedOutputs(getEvaluation());
  });

  // Offer 卡片内城市参考填充下拉框（保留所选城市显示并持久保存）
  cardsGrid?.addEventListener('change', (e) => {
    const select = e.target.closest('[data-action="apply-city"]');
    if (!select) return;
    const offerId = select.dataset.offerId;
    const offer = state.offers.find((o) => o.id === offerId);
    if (!offer) return;

    if (!select.value) {
      offer.cityKey = '';
      select.classList.remove('is-selected');
      saveState();
      return;
    }

    const city = CITY_PRESETS[select.value];
    if (!city) return;

    const prevCity = offer.cityKey ? CITY_PRESETS[offer.cityKey] : null;
    const clampedSocial = Math.min(city.socialMax, Math.max(city.socialMin, offer.baseSalary));
    const clampedHousing = Math.min(city.housingMax, Math.max(city.housingMin, offer.baseSalary));

    offer.cityKey = city.key;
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
    if (offer.monthlyLivingCost === 0 || (prevCity && offer.monthlyLivingCost === prevCity.livingCost)) {
      offer.monthlyLivingCost = city.livingCost;
    }

    select.classList.add('is-selected');
    saveState();
    syncOfferInputsInPlace(offer);
    updateComputedOutputs(getEvaluation());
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
      saveState();
      syncOfferInputsInPlace(offer);
      updateComputedOutputs(getEvaluation());
      showToast(`${offer.name} 五险一金基数已同步为 ¥${salary.toLocaleString('zh-CN')}`);
      return;
    }

    if (action === 'apply-schedule') {
      const preset = SCHEDULE_PRESETS.find((s) => s.key === scheduleKey);
      if (!preset) return;
      offer.workDaysPerWeek = preset.workDaysPerWeek;
      offer.dailyWorkHours = preset.dailyWorkHours;
      offer.wlbSubjective = preset.wlbSubjective;
      saveState();
      syncOfferInputsInPlace(offer);
      updateComputedOutputs(getEvaluation());
      return;
    }

    if (action === 'adopt-wlb') {
      const evaluation = getEvaluation();
      const targetItem = evaluation.offers.find((i) => i.offer.id === offerId);
      if (!targetItem) return;
      offer.wlbSubjective = Math.min(10, Math.max(1, Math.round(targetItem.financials.objectiveWlb)));
      saveState();
      syncOfferInputsInPlace(offer);
      updateComputedOutputs(getEvaluation());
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
      saveState();
      fullRender();
      showToast(`已复制 ${offer.name}`);
      return;
    }

    if (action === 'delete-offer') {
      if (state.offers.length <= 1) return;
      state.offers = state.offers.filter((o) => o.id !== offerId);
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
