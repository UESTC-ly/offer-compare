import { calculateOfferFinancials, projectOfferGrowth } from './tax.js';

/** 6 个决策评估维度 */
export const DIMENSIONS = [
  { key: 'income', label: '税后总收益', shortLabel: '税后收益' },
  { key: 'hourly', label: '真实时薪', shortLabel: '真实时薪' },
  { key: 'wlb', label: '工作强度 (WLB)', shortLabel: 'WLB' },
  { key: 'growth', label: '未来发展', shortLabel: '未来发展' },
  { key: 'stability', label: '稳定与团队氛围', shortLabel: '稳定团队' },
  { key: 'city', label: '城市与生活适配', shortLabel: '城市适配' },
];

/** 4 套决策权重预设 */
export const WEIGHT_PRESETS = {
  balanced: {
    key: 'balanced',
    label: '均衡决策',
    description: '兼顾现金回报、时薪效率、生活平衡与长期成长',
    weights: { income: 28, hourly: 18, wlb: 18, growth: 20, stability: 10, city: 6 },
  },
  money: {
    key: 'money',
    label: '搞钱优先',
    description: '高权重聚焦年度综合净收益与真实时薪',
    weights: { income: 44, hourly: 20, wlb: 8, growth: 14, stability: 8, city: 6 },
  },
  growth: {
    key: 'growth',
    label: '成长跃迁',
    description: '看重技术成长、平台背书与晋升空间',
    weights: { income: 20, hourly: 12, wlb: 10, growth: 38, stability: 12, city: 8 },
  },
  wlb: {
    key: 'wlb',
    label: '生活平衡 WLB',
    description: '优先保障个人时间、低强度与高时薪性价比',
    weights: { income: 18, hourly: 22, wlb: 32, growth: 10, stability: 10, city: 8 },
  },
};

function clampScore10(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 5;
  return Math.min(10, Math.max(1, num));
}

function round1(val) {
  return Math.round((val + Number.EPSILON) * 10) / 10;
}

/**
 * 将任意正权重归一化为总和 1 的比例，同时返回总和为 100 的百分比整数展示值
 * @param {Record<string, number>} rawWeights
 */
export function normalizeWeights(rawWeights = {}) {
  const keys = DIMENSIONS.map((d) => d.key);
  const clean = {};
  let sum = 0;

  for (const key of keys) {
    const val = Number(rawWeights[key]);
    const safe = Number.isFinite(val) && val > 0 ? val : 0;
    clean[key] = safe;
    sum += safe;
  }

  const ratios = {};
  if (sum <= 0) {
    const eq = 1 / keys.length;
    for (const key of keys) ratios[key] = eq;
  } else {
    for (const key of keys) ratios[key] = clean[key] / sum;
  }

  // 最大余额法保证展示百分比之和精确等于 100
  const rawPercents = keys.map((key) => ({
    key,
    exact: ratios[key] * 100,
    floor: Math.floor(ratios[key] * 100),
    rem: ratios[key] * 100 - Math.floor(ratios[key] * 100),
  }));
  let remainder = 100 - rawPercents.reduce((acc, item) => acc + item.floor, 0);
  const sortedByRem = [...rawPercents].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < sortedByRem.length && remainder > 0; i += 1) {
    sortedByRem[i].floor += 1;
    remainder -= 1;
  }

  const percents = {};
  for (const item of rawPercents) {
    percents[item.key] = item.floor;
  }

  return { ratios, percents };
}

/**
 * Ratio-to-Best 归一化：100 * max(0, v) / maxVal
 * 避免微弱金额差距被 min-max 夸大成 0 vs 100
 * @param {number[]} values
 * @returns {number[]}
 */
export function ratioToBest(values) {
  if (!Array.isArray(values) || values.length === 0) return [];
  const maxVal = Math.max(...values, 0);
  if (maxVal <= 0) return values.map(() => 0);
  return values.map((v) => round1((100 * Math.max(0, Number(v) || 0)) / maxVal));
}

function scoreWithNormalizedWeights(items, ratios) {
  return items
    .map((item) => {
      let total = 0;
      const contributions = {};
      for (const dim of DIMENSIONS) {
        const contrib = item.dimensionScores[dim.key] * ratios[dim.key];
        contributions[dim.key] = contrib;
        total += contrib;
      }
      return {
        ...item,
        contributions,
        totalScore: round1(total),
      };
    })
    .sort((a, b) => b.totalScore - a.totalScore);
}

/**
 * 对多份 Offer 进行财务测算、六维评分、推荐排序与反事实偏好反转分析
 * @param {object[]} offers
 * @param {{ weights?: Record<string, number>, equityTaxMode?: 'separate' | 'combined', useLivingCost?: boolean }} options
 */
export function evaluateOffers(offers, options = {}) {
  const safeOffers = Array.isArray(offers) ? offers : [];
  const equityTaxMode = options.equityTaxMode === 'combined' ? 'combined' : 'separate';
  const useLivingCost = Boolean(options.useLivingCost);
  const rawYears = Math.round(Number(options.projectionYears));
  const scoringYears = Number.isFinite(rawYears) ? Math.min(30, Math.max(1, rawYears)) : 1;
  const { ratios, percents } = normalizeWeights(options.weights || WEIGHT_PRESETS.balanced.weights);

  if (safeOffers.length === 0) {
    return {
      offers: [],
      ranked: [],
      winner: null,
      runnerUp: null,
      scoreGap: 0,
      confidenceTier: '暂无数据',
      confidenceDetail: '请至少添加一份 Offer 开始对比。',
      winningReasons: [],
      tradeoffs: [],
      sensitivity: [],
      reversalInsights: [],
      weights: { ratios, percents },
      useLivingCost,
      equityTaxMode,
      scoringYears,
    };
  }

  const financialsList = safeOffers.map((offer) =>
    calculateOfferFinancials(offer, { equityTaxMode })
  );
  const projectionsList = safeOffers.map((offer) =>
    projectOfferGrowth(offer, { years: scoringYears, equityTaxMode })
  );

  const incomeMetricValues = financialsList.map((fin, idx) => {
    if (scoringYears > 1) {
      const finalYear = projectionsList[idx].finalYear;
      return useLivingCost ? finalYear.cumulativeNetAssets : finalYear.cumulativeNetTotal;
    }
    return useLivingCost ? fin.annualNetSavings : fin.annualNetTotal;
  });

  const hourlyMetricValues = financialsList.map((fin, idx) => {
    if (scoringYears > 1) {
      const avgAnnualNet = projectionsList[idx].finalYear.cumulativeNetTotal / scoringYears;
      return Math.round((avgAnnualNet / fin.annualWorkHoursWithCommute) * 100) / 100;
    }
    return fin.hourlyRateWithCommute;
  });

  const incomeScores = ratioToBest(incomeMetricValues);
  const hourlyScores = ratioToBest(hourlyMetricValues);

  const enriched = safeOffers.map((offer, idx) => {
    const fin = financialsList[idx];
    const projection = projectionsList[idx];
    const wlbSubjective = clampScore10(offer.wlbSubjective);
    const growthTech = clampScore10(offer.growthTech);
    const growthBrand = clampScore10(offer.growthBrand);
    const growthPromotion = clampScore10(offer.growthPromotion);
    const stability = clampScore10(offer.stability);
    const teamCulture = clampScore10(offer.teamCulture);
    const cityFit = clampScore10(offer.cityFit);

    const dimensionScores = {
      income: incomeScores[idx],
      hourly: hourlyScores[idx],
      wlb: round1((0.5 * fin.objectiveWlb + 0.5 * wlbSubjective) * 10),
      growth: round1((0.45 * growthTech + 0.30 * growthBrand + 0.25 * growthPromotion) * 10),
      stability: round1((0.55 * stability + 0.45 * teamCulture) * 10),
      city: round1(cityFit * 10),
    };

    return {
      offer,
      financials: fin,
      projection,
      dimensionScores,
      incomeMetric: incomeMetricValues[idx],
      hourlyMetric: hourlyMetricValues[idx],
    };
  });

  const ranked = scoreWithNormalizedWeights(enriched, ratios);
  const winner = ranked[0];
  const runnerUp = ranked.length > 1 ? ranked[1] : null;
  const scoreGap = runnerUp ? round1(winner.totalScore - runnerUp.totalScore) : 0;

  let confidenceTier = '单份基线';
  let confidenceDetail = '当前仅有一份 Offer，可添加对比项生成横向推荐结论。';
  if (runnerUp) {
    if (scoreGap >= 8) {
      confidenceTier = '明确推荐';
      confidenceDetail = `领先第二名 ${scoreGap.toFixed(1)} 分，在当前权重体系下具备显著综合优势。`;
    } else if (scoreGap >= 3) {
      confidenceTier = '综合略优';
      confidenceDetail = `领先第二名 ${scoreGap.toFixed(1)} 分，核心维度占优但仍需结合个人偏好权衡。`;
    } else {
      confidenceTier = '势均力敌';
      confidenceDetail = `与第二名仅差 ${scoreGap.toFixed(1)} 分，两者各有侧重，决策容错率接近。`;
    }
  }

  // 量化核心胜出理由与需权衡短板
  const winningReasons = [];
  const tradeoffs = [];

  if (runnerUp) {
    const dimDeltas = DIMENSIONS.map((dim) => ({
      ...dim,
      winnerScore: winner.dimensionScores[dim.key],
      runnerScore: runnerUp.dimensionScores[dim.key],
      weightedDelta: winner.contributions[dim.key] - runnerUp.contributions[dim.key],
    }));

    const positives = [...dimDeltas]
      .filter((d) => d.weightedDelta > 0.3)
      .sort((a, b) => b.weightedDelta - a.weightedDelta)
      .slice(0, 3);

    for (const item of positives) {
      if (item.key === 'income') {
        const diff = winner.incomeMetric - runnerUp.incomeMetric;
        const metricLabel =
          scoringYears > 1
            ? `${scoringYears}年${useLivingCost ? '扣消费累计净资产' : '累计总资产(含公积金)'}`
            : useLivingCost
              ? '扣除生活成本年结余'
              : '年度综合净收益';
        winningReasons.push(
          `${metricLabel}多约 ¥${Math.round(diff).toLocaleString('zh-CN')}（${item.winnerScore.toFixed(1)} vs ${item.runnerScore.toFixed(1)} 分）`
        );
      } else if (item.key === 'hourly') {
        const prefix = scoringYears > 1 ? `${scoringYears}年均含通勤真实时薪` : '含通勤真实时薪';
        winningReasons.push(
          `${prefix} ¥${winner.hourlyMetric.toFixed(1)}/h，高于对比项 ¥${runnerUp.hourlyMetric.toFixed(1)}/h`
        );
      } else if (item.key === 'wlb') {
        winningReasons.push(
          `WLB 得分显著占优（${item.winnerScore.toFixed(1)} vs ${item.runnerScore.toFixed(1)}），每周总投入少 ${(runnerUp.financials.weeklyTotalHours - winner.financials.weeklyTotalHours).toFixed(1)}h`
        );
      } else {
        winningReasons.push(
          `「${item.label}」维度领先（${item.winnerScore.toFixed(1)} vs ${item.runnerScore.toFixed(1)} 分）`
        );
      }
    }

    const negatives = [...dimDeltas]
      .filter((d) => d.runnerScore - d.winnerScore >= 4)
      .sort((a, b) => a.winnerScore - a.runnerScore - (b.winnerScore - b.runnerScore))
      .slice(0, 2);

    for (const item of negatives) {
      if (item.key === 'wlb') {
        tradeoffs.push(
          `工作强度高于 ${runnerUp.offer.name}：每周总投入 ${winner.financials.weeklyTotalHours.toFixed(1)}h（对比 ${runnerUp.financials.weeklyTotalHours.toFixed(1)}h）`
        );
      } else if (item.key === 'income') {
        const diff = runnerUp.incomeMetric - winner.incomeMetric;
        const metricLabel =
          scoringYears > 1
            ? `${scoringYears}年${useLivingCost ? '扣消费累计净资产' : '累计总资产'}`
            : useLivingCost
              ? '年净结余'
              : '年度综合净收益';
        tradeoffs.push(
          `${metricLabel}比 ${runnerUp.offer.name} 少约 ¥${Math.round(diff).toLocaleString('zh-CN')}`
        );
      } else {
        tradeoffs.push(
          `「${item.label}」略弱于 ${runnerUp.offer.name}（${item.winnerScore.toFixed(1)} vs ${item.runnerScore.toFixed(1)} 分）`
        );
      }
    }
  }

  for (const warn of winner.financials.warnings) {
    tradeoffs.push(`${warn.title}：${warn.detail}`);
  }

  // 程序化验算 4 套预设下的偏好反转敏感度
  const sensitivity = [];
  const reversalInsights = [];
  if (ranked.length > 1) {
    for (const preset of Object.values(WEIGHT_PRESETS)) {
      const presetNorm = normalizeWeights(preset.weights);
      const presetRanked = scoreWithNormalizedWeights(enriched, presetNorm.ratios);
      const presetWinner = presetRanked[0];
      const presetRunner = presetRanked[1];
      const presetGap = round1(presetWinner.totalScore - presetRunner.totalScore);
      const flipped = presetWinner.offer.id !== winner.offer.id;
      sensitivity.push({
        presetKey: preset.key,
        label: preset.label,
        winnerId: presetWinner.offer.id,
        winnerName: presetWinner.offer.name,
        winnerScore: presetWinner.totalScore,
        scoreGap: presetGap,
        flipped,
      });
      if (flipped) {
        reversalInsights.push(
          `若切换为「${preset.label}」偏好，${presetWinner.offer.name} 将反超 ${winner.offer.name}（领先 ${presetGap.toFixed(1)} 分）。`
        );
      }
    }
  }

  // 把排名顺序和原始顺序同时暴露，方便 UI 对齐卡片和榜单
  const byId = new Map(ranked.map((item, rankIdx) => [item.offer.id, { ...item, rank: rankIdx + 1 }]));
  const ordered = safeOffers.map((o) => byId.get(o.id));

  return {
    offers: ordered,
    ranked: ranked.map((item, idx) => ({ ...item, rank: idx + 1 })),
    winner: byId.get(winner.offer.id),
    runnerUp: runnerUp ? byId.get(runnerUp.offer.id) : null,
    scoreGap,
    confidenceTier,
    confidenceDetail,
    winningReasons,
    tradeoffs,
    sensitivity,
    reversalInsights,
    weights: { ratios, percents },
    useLivingCost,
    equityTaxMode,
    scoringYears,
  };
}
