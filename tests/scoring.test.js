import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  WEIGHT_PRESETS,
  evaluateOffers,
  normalizeWeights,
  ratioToBest,
} from '../src/scoring.js';
import { createDefaultOffer, createInitialOffers } from '../src/presets.js';

describe('六维评分、权重归一化与推荐反转测试', () => {
  it('normalizeWeights 保证比例和为 1 且展示百分比之和为 100', () => {
    const res = normalizeWeights({
      income: 10,
      hourly: 5,
      wlb: 5,
      growth: 5,
      stability: 3,
      city: 2,
    });
    const ratioSum = Object.values(res.ratios).reduce((a, b) => a + b, 0);
    const pctSum = Object.values(res.percents).reduce((a, b) => a + b, 0);

    assert.ok(Math.abs(ratioSum - 1) < 1e-9);
    assert.equal(pctSum, 100);

    // 全 0 权重安全兜底为均分
    const zeroFallback = normalizeWeights({
      income: 0,
      hourly: 0,
      wlb: 0,
      growth: 0,
      stability: 0,
      city: 0,
    });
    const zeroSum = Object.values(zeroFallback.ratios).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(zeroSum - 1) < 1e-9);
  });

  it('ratioToBest 保留真实比例差距，避免小额差被放大成 0 vs 100', () => {
    const scores = ratioToBest([200000, 220000]);
    assert.equal(scores[1], 100);
    assert.ok(scores[0] > 90 && scores[0] < 92, `预期约 90.9，实际 ${scores[0]}`);
    assert.deepEqual(ratioToBest([0, 0]), [0, 0]);
  });

  it('createInitialOffers 初始化两份相同的基准 Offer（Offer 1 / Offer 2）', () => {
    const initial = createInitialOffers();
    assert.equal(initial.length, 2);
    assert.equal(initial[0].name, 'Offer 1');
    assert.equal(initial[1].name, 'Offer 2');

    const evalRes = evaluateOffers(initial);
    assert.equal(evalRes.offers[0].financials.annualNetTotal, 233520);
    assert.equal(evalRes.offers[1].financials.annualNetTotal, 233520);
    assert.equal(evalRes.confidenceTier, '势均力敌');
  });

  it('稳健低强度 Offer 与高薪高强度 Offer 在均衡决策与 WLB 偏好间触发反转提示', () => {
    const offers = [
      createDefaultOffer({
        id: 'offer-1',
        name: 'Offer 1',
        wlbSubjective: 9,
      }),
      createDefaultOffer({
        id: 'offer-2',
        name: 'Offer 2',
        baseSalary: 26000,
        housingBase: 26000,
        pensionBase: 26000,
        medicalBase: 26000,
        maternityBase: 26000,
        unemploymentBase: 26000,
        bonusSeparate: 52000,
        equityBuyback: 20000,
        signOnBonus: 20000,
        workDaysPerWeek: 5.5,
        dailyWorkHours: 10.5,
        commuteMinutesOneWay: 45,
        annualLeaveDays: 7,
        wlbSubjective: 4,
        growthTech: 9,
        growthBrand: 9,
        growthPromotion: 8,
        stability: 6,
        teamCulture: 7,
        cityFit: 7,
      }),
    ];

    const balancedEval = evaluateOffers(offers, {
      weights: WEIGHT_PRESETS.balanced.weights,
    });
    const wlbEval = evaluateOffers(offers, {
      weights: WEIGHT_PRESETS.wlb.weights,
    });

    assert.equal(balancedEval.winner.offer.id, 'offer-2');
    assert.equal(wlbEval.winner.offer.id, 'offer-1');
    assert.ok(balancedEval.reversalInsights.length >= 1);
    assert.ok(balancedEval.sensitivity.some((s) => s.flipped));
  });

  it('生活成本评分开关可翻转高薪高消费城市与高性价比城市的收益得分', () => {
    const highPayHighCost = createDefaultOffer({
      id: 'tier1',
      name: '高薪高消费城市',
      baseSalary: 25000,
      housingBase: 25000,
      pensionBase: 25000,
      medicalBase: 25000,
      maternityBase: 25000,
      unemploymentBase: 25000,
      monthlyLivingCost: 11000,
    });
    const moderatePayLowCost = createDefaultOffer({
      id: 'new-tier1',
      name: '新一线高性价比',
      baseSalary: 22000,
      housingBase: 22000,
      pensionBase: 22000,
      medicalBase: 22000,
      maternityBase: 22000,
      unemploymentBase: 22000,
      monthlyLivingCost: 4000,
    });

    const grossEval = evaluateOffers([highPayHighCost, moderatePayLowCost], {
      useLivingCost: false,
    });
    const netEval = evaluateOffers([highPayHighCost, moderatePayLowCost], {
      useLivingCost: true,
    });

    assert.ok(
      grossEval.offers[0].dimensionScores.income > grossEval.offers[1].dimensionScores.income
    );
    assert.ok(
      netEval.offers[1].dimensionScores.income > netEval.offers[0].dimensionScores.income
    );
  });

  it('置信度分级与单份 Offer 边界处理', () => {
    const single = evaluateOffers([createDefaultOffer({ id: 'only-one' })]);
    assert.equal(single.confidenceTier, '单份基线');
    assert.equal(single.runnerUp, null);

    const closeA = createDefaultOffer({ id: 'a', name: 'A', baseSalary: 20000 });
    const closeB = createDefaultOffer({ id: 'b', name: 'B', baseSalary: 20200 });
    const closeEval = evaluateOffers([closeA, closeB]);
    assert.equal(closeEval.confidenceTier, '势均力敌');
  });

  it('调高「平均每3年涨薪」与推演周期时，综合决策评分与胜出者实时联动变化', () => {
    const o1 = createDefaultOffer({ id: 'o1', name: 'Offer 1', raiseAmountPer3Years: 120000 });
    const o2 = createDefaultOffer({ id: 'o2', name: 'Offer 2', raiseAmountPer3Years: 30000 });

    // 仅按首年评分时，两者首年完全一致（不计入未来涨薪）
    const yr1Eval = evaluateOffers([o1, o2], { projectionYears: 1 });
    assert.equal(yr1Eval.offers[0].totalScore, yr1Eval.offers[1].totalScore);

    // 计入 3 年及以上推演后，高涨薪 Offer 1 的累计薪资、年均时薪与综合评分均领先
    const yr3Eval = evaluateOffers([o1, o2], { projectionYears: 3 });
    assert.ok(yr3Eval.offers[0].dimensionScores.income > yr3Eval.offers[1].dimensionScores.income);
    assert.ok(yr3Eval.offers[0].dimensionScores.hourly > yr3Eval.offers[1].dimensionScores.hourly);
    assert.ok(yr3Eval.offers[0].totalScore > yr3Eval.offers[1].totalScore);
    assert.equal(yr3Eval.winner.offer.id, 'o1');

    // 低起薪高成长 vs 高起薪低成长：1 年期 vs 10 年期胜出者反转
    const slowHighStart = createDefaultOffer({
      id: 'slow',
      name: '高起薪慢涨',
      baseSalary: 24000,
      housingBase: 24000,
      pensionBase: 24000,
      medicalBase: 24000,
      maternityBase: 24000,
      unemploymentBase: 24000,
      raiseAmountPer3Years: 10000,
    });
    const fastLowStart = createDefaultOffer({
      id: 'fast',
      name: '低起薪高涨',
      baseSalary: 18000,
      housingBase: 18000,
      pensionBase: 18000,
      medicalBase: 18000,
      maternityBase: 18000,
      unemploymentBase: 18000,
      raiseAmountPer3Years: 90000,
    });
    assert.equal(evaluateOffers([slowHighStart, fastLowStart], { projectionYears: 1 }).winner.offer.id, 'slow');
    assert.equal(evaluateOffers([slowHighStart, fastLowStart], { projectionYears: 10 }).winner.offer.id, 'fast');
  });
});
