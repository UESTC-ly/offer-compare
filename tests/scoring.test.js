import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  WEIGHT_PRESETS,
  evaluateOffers,
  normalizeWeights,
  ratioToBest,
} from '../src/scoring.js';
import { SCENARIO_PRESETS, createDefaultOffer } from '../src/presets.js';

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

  it('默认演示场景在均衡决策与 WLB 偏好间触发反转提示', () => {
    const offers = SCENARIO_PRESETS.default.offers;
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
});
