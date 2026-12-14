import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  BONUS_BLIND_SPOTS,
  calcComprehensiveTax,
  calcSeparateBonusTax,
  calculateOfferFinancials,
  checkBonusBlindSpot,
  projectOfferGrowth,
} from '../src/tax.js';
import { createDefaultOffer } from '../src/presets.js';
import { renderGrowthProjectionChart } from '../src/charts.js';

describe('中国个税与五险一金核心计算', () => {
  it('图中基准默认参数手算锚点校验（20000 月薪，零专项扣除与补贴）', () => {
    const baseline = createDefaultOffer({
      id: 'baseline',
      name: 'Offer 1',
      monthlyAllowance: 0,
      specialDeduction: 0,
      monthlyLivingCost: 0,
    });
    const fin = calculateOfferFinancials(baseline);

    assert.equal(fin.monthlyPersonalSocial, 2100);
    assert.equal(fin.annualPersonalSocial, 25200);
    assert.equal(fin.annualPension, 19200);
    assert.equal(fin.annualMedical, 4800);
    assert.equal(fin.annualMaternity, 0);
    assert.equal(fin.annualUnemployment, 1200);
    assert.equal(fin.grossTotalPackage, 268800);
    assert.equal(fin.monthlyBilateralHousing, 4800);
    assert.equal(fin.annualBilateralHousing, 57600);
    assert.equal(fin.taxableComprehensiveIncome, 126000);
    assert.equal(fin.totalTax, 10080);
    assert.equal(fin.annualAfterTaxCash, 175920);
    assert.equal(fin.annualNetTotal, 233520);
    assert.equal(fin.steadyStateNetTotal, 233520);
  });

  it('综合所得 7 级税率边界连续性（无跳变断崖）', () => {
    const thresholds = [36000, 144000, 300000, 420000, 660000, 960000];
    assert.equal(calcComprehensiveTax(0), 0);
    assert.equal(calcComprehensiveTax(-5000), 0);

    for (const t of thresholds) {
      const left = calcComprehensiveTax(t);
      const right = calcComprehensiveTax(t + 0.01);
      assert.ok(
        right >= left && right - left < 0.02,
        `阈值 ${t} 处应连续：left=${left}, right=${right}`
      );
    }
  });

  it('年终奖单独计税 6 个盲区精确检测与安全区校验', () => {
    const insideSamples = [37000, 150000, 310000, 430000, 680000, 1000000];
    insideSamples.forEach((amount, idx) => {
      const res = checkBonusBlindSpot(amount);
      assert.equal(res.inBlindSpot, true, `${amount} 应落入第 ${idx + 1} 个盲区`);
      assert.equal(res.lower, BONUS_BLIND_SPOTS[idx].lower);
      assert.ok(res.loss > 0, `盲区 ${amount} 应存在实得损失`);
    });

    // 左边界与超出右边界不应触发盲区
    for (const zone of BONUS_BLIND_SPOTS) {
      assert.equal(checkBonusBlindSpot(zone.lower).inBlindSpot, false);
      assert.equal(checkBonusBlindSpot(zone.upper + 1).inBlindSpot, false);
    }

    // 单独计税计算检查
    assert.equal(calcSeparateBonusTax(36000), 1080);
    assert.equal(calcSeparateBonusTax(144000), 14190);
  });

  it('年终奖单独计税 vs 并入综合所得自动节税建议', () => {
    // 较低月薪 + 较大年终奖：并入综合所得可能更省税或反之
    const offerHighBonusLowBase = createDefaultOffer({
      baseSalary: 6000,
      housingBase: 6000,
      pensionBase: 6000,
      medicalBase: 6000,
      maternityBase: 6000,
      unemploymentBase: 6000,
      bonusSeparate: 60000,
      specialDeduction: 2000,
    });
    const fin = calculateOfferFinancials(offerHighBonusLowBase);
    assert.ok(fin.bonusTaxAdvice !== null, '存在 >100 元税差时应输出计税优化建议');
    assert.equal(fin.bonusTaxAdvice.recommendedMode, 'combined');
    assert.ok(fin.bonusTaxAdvice.savingAmount > 100);
  });

  it('期权回购计税模式切换（单独计税 vs 并入综合所得）', () => {
    const offer = createDefaultOffer({
      baseSalary: 25000,
      housingBase: 25000,
      pensionBase: 25000,
      medicalBase: 25000,
      maternityBase: 25000,
      unemploymentBase: 25000,
      equityBuyback: 80000,
    });
    const sep = calculateOfferFinancials(offer, { equityTaxMode: 'separate' });
    const comb = calculateOfferFinancials(offer, { equityTaxMode: 'combined' });

    assert.ok(sep.equityTax > 0);
    assert.equal(comb.equityTax, 0);
    assert.ok(comb.totalTax > sep.totalTax, '高基数下期权并入综合所得应适用更高边际税率');
  });

  it('签字费剔除后次年常态净收益与 >=8% 占比预警', () => {
    const offer = createDefaultOffer({
      baseSalary: 20000,
      signOnBonus: 30000,
    });
    const fin = calculateOfferFinancials(offer);

    assert.ok(fin.annualNetTotal > fin.steadyStateNetTotal);
    assert.equal(fin.steadyStateNetTotal, 233520);
    assert.ok(fin.signOnShare >= 0.08);
    assert.ok(fin.warnings.some((w) => w.type === 'sign-on'));
  });

  it('工时、年工作天数、双口径真实时薪及 >=60h 预警', () => {
    const offer = createDefaultOffer({
      baseSalary: 20000,
      workDaysPerWeek: 6,
      dailyWorkHours: 10,
      commuteMinutesOneWay: 45,
      annualLeaveDays: 5,
    });
    const fin = calculateOfferFinancials(offer);

    assert.equal(fin.annualWorkDays, 6 * 52 - 11 - 5);
    assert.equal(fin.weeklyWorkHours, 60);
    assert.equal(fin.weeklyTotalHours, 69);
    assert.ok(fin.hourlyRateNoCommute > fin.hourlyRateWithCommute);
    assert.ok(fin.warnings.some((w) => w.type === 'overload'));
  });

  it('未来多年涨薪与累计薪资推演：0 涨薪、签字费仅计首年、每3年线性固定增量与反超验证', () => {
    const baseWithSignOn = createDefaultOffer({
      baseSalary: 20000,
      signOnBonus: 30000,
      raiseAmountPer3Years: 0,
    });
    const flatProj = projectOfferGrowth(baseWithSignOn, { years: 5 });
    assert.equal(flatProj.timeline.length, 5);
    assert.ok(flatProj.timeline[0].annualNetTotal > flatProj.timeline[1].annualNetTotal);
    assert.equal(flatProj.timeline[1].annualNetTotal, 233520);
    assert.equal(flatProj.timeline[4].annualNetTotal, 233520);
    assert.equal(flatProj.timeline[0].cumulativeGrossTotal, 268800 + 30000);
    assert.equal(flatProj.timeline[4].cumulativeGrossTotal, 268800 * 5 + 30000);
    assert.equal(flatProj.timeline[4].cumulativeGrossCash, 240000 * 5 + 30000);

    // 每3年固定涨薪 60,000（每年 +20,000 线性增量，非指数复利）：
    // 第1年 268800，第4年 +60000=328800，第7年 +120000=388800，第10年 +180000=448800
    const growthOffer = createDefaultOffer({
      baseSalary: 20000,
      raiseAmountPer3Years: 60000,
      monthlyLivingCost: 5000,
    });
    const growthProj = projectOfferGrowth(growthOffer, { years: 10 });
    assert.equal(growthProj.annualRaiseAmount, 20000);
    assert.equal(growthProj.timeline[0].grossTotalPackage, 268800);
    assert.ok(Math.abs(growthProj.timeline[3].grossTotalPackage - 328800) < 1);
    assert.ok(Math.abs(growthProj.timeline[6].grossTotalPackage - 388800) < 1);
    assert.ok(Math.abs(growthProj.timeline[9].grossTotalPackage - 448800) < 1);
    assert.equal(
      Math.round(growthProj.finalYear.cumulativeNetTotal - growthProj.finalYear.cumulativeNetAssets),
      5000 * 12 * 10
    );

    // 起薪低但每3年+90,000 的 Offer 在 15 年周期内累计薪资反超起薪高但每3年+10,000 的 Offer
    const lowStartHighGrowth = projectOfferGrowth(
      createDefaultOffer({ baseSalary: 18000, housingBase: 18000, pensionBase: 18000, medicalBase: 18000, maternityBase: 18000, unemploymentBase: 18000, raiseAmountPer3Years: 90000 }),
      { years: 15 }
    );
    const highStartLowGrowth = projectOfferGrowth(
      createDefaultOffer({ baseSalary: 24000, housingBase: 24000, pensionBase: 24000, medicalBase: 24000, maternityBase: 24000, unemploymentBase: 24000, raiseAmountPer3Years: 10000 }),
      { years: 15 }
    );
    assert.ok(lowStartHighGrowth.year1.cumulativeNetTotal < highStartLowGrowth.year1.cumulativeNetTotal);
    assert.ok(lowStartHighGrowth.finalYear.cumulativeNetTotal > highStartLowGrowth.finalYear.cumulativeNetTotal);
  });

  it('多年走势 SVG 图为每一年渲染数据节点、热区列与逐年数值微标签', () => {
    const o1 = createDefaultOffer({ id: 'o1', name: 'Offer 1', raiseAmountPer3Years: 60000 });
    const o2 = createDefaultOffer({ id: 'o2', name: 'Offer 2', raiseAmountPer3Years: 20000 });
    const html = renderGrowthProjectionChart([
      { offer: o1, colorIndex: 0, projection: projectOfferGrowth(o1, { years: 10 }) },
      { offer: o2, colorIndex: 1, projection: projectOfferGrowth(o2, { years: 10 }) },
    ]);

    for (let yr = 1; yr <= 10; yr += 1) {
      assert.ok(html.includes(`data-dot-year="${yr}"`), `缺少第 ${yr} 年节点`);
      assert.ok(html.includes(`data-chart-year="${yr}"`), `缺少第 ${yr} 年交互热区`);
    }
    assert.ok(html.includes('svg-data-label'), '10年以内应直接渲染逐年数据标签');
    assert.ok(html.includes('growthHoverReadout'), '应包含悬停/点击联动读数条');
    assert.ok(html.includes('累计税后薪资'));
    assert.equal(html.includes('资产'), false);

    const preTaxHtml = renderGrowthProjectionChart(
      [
        { offer: o1, colorIndex: 0, projection: projectOfferGrowth(o1, { years: 10 }) },
        { offer: o2, colorIndex: 1, projection: projectOfferGrowth(o2, { years: 10 }) },
      ],
      { growthTaxBasis: 'preTax' }
    );
    assert.ok(preTaxHtml.includes('税前总收入'));
    assert.ok(preTaxHtml.includes('累计税前薪资'));
    assert.equal(preTaxHtml.includes('资产'), false);
  });
});
