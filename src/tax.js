/**
 * 中国大陆个人所得税、五险一金、年终奖盲区、工时与真实时薪纯函数计算模块
 */

export const ANNUAL_BASIC_DEDUCTION = 60000;

/** 年度综合所得 7 级超额累进税率表 */
export const COMPREHENSIVE_TAX_BRACKETS = [
  { limit: 36000, rate: 0.03, quickDeduction: 0 },
  { limit: 144000, rate: 0.10, quickDeduction: 2520 },
  { limit: 300000, rate: 0.20, quickDeduction: 16920 },
  { limit: 420000, rate: 0.25, quickDeduction: 31920 },
  { limit: 660000, rate: 0.30, quickDeduction: 52920 },
  { limit: 960000, rate: 0.35, quickDeduction: 85920 },
  { limit: Infinity, rate: 0.45, quickDeduction: 181920 },
];

/** 全年一次性奖金单独计税 7 级按月换算表（以 bonus / 12 查表） */
export const SEPARATE_BONUS_BRACKETS = [
  { monthlyLimit: 3000, rate: 0.03, quickDeduction: 0 },
  { monthlyLimit: 12000, rate: 0.10, quickDeduction: 210 },
  { monthlyLimit: 25000, rate: 0.20, quickDeduction: 1410 },
  { monthlyLimit: 35000, rate: 0.25, quickDeduction: 2660 },
  { monthlyLimit: 55000, rate: 0.30, quickDeduction: 4410 },
  { monthlyLimit: 80000, rate: 0.35, quickDeduction: 7160 },
  { monthlyLimit: Infinity, rate: 0.45, quickDeduction: 15160 },
];

/** 年终奖单独计税 6 个左开右闭盲区区间 (lower, upper] */
export const BONUS_BLIND_SPOTS = [
  { lower: 36000, upper: 38566.67 },
  { lower: 144000, upper: 160500 },
  { lower: 300000, upper: 318333.33 },
  { lower: 420000, upper: 447500 },
  { lower: 660000, upper: 706538.46 },
  { lower: 960000, upper: 1120000 },
];

function toNonNegative(val, fallback = 0) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num;
}

function round2(val) {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * 计算年度综合所得应纳税额（超额累进）
 * @param {number} taxableIncome 应纳税所得额
 * @returns {number}
 */
export function calcComprehensiveTax(taxableIncome) {
  const income = toNonNegative(taxableIncome, 0);
  if (income <= 0) return 0;
  const bracket = COMPREHENSIVE_TAX_BRACKETS.find((b) => income <= b.limit);
  return round2(Math.max(0, income * bracket.rate - bracket.quickDeduction));
}

/**
 * 计算年终奖单独计税应纳税额
 * @param {number} bonus 单独计税年终奖金额
 * @returns {number}
 */
export function calcSeparateBonusTax(bonus) {
  const amount = toNonNegative(bonus, 0);
  if (amount <= 0) return 0;
  const monthly = amount / 12;
  const bracket = SEPARATE_BONUS_BRACKETS.find((b) => monthly <= b.monthlyLimit);
  return round2(Math.max(0, amount * bracket.rate - bracket.quickDeduction));
}

/**
 * 检测单独计税年终奖是否落入 6 个“多发少得”盲区
 * @param {number} bonusSeparate
 * @returns {{ inBlindSpot: boolean, lower: number, upper: number, safeAmount: number, loss: number }}
 */
export function checkBonusBlindSpot(bonusSeparate) {
  const amount = toNonNegative(bonusSeparate, 0);
  const hit = BONUS_BLIND_SPOTS.find((zone) => amount > zone.lower && amount <= zone.upper);
  if (!hit) {
    return { inBlindSpot: false, lower: 0, upper: 0, safeAmount: 0, loss: 0 };
  }
  const netAtSafe = hit.lower - calcSeparateBonusTax(hit.lower);
  const netAtCurrent = amount - calcSeparateBonusTax(amount);
  const loss = round2(Math.max(0, netAtSafe - netAtCurrent));
  return {
    inBlindSpot: true,
    lower: hit.lower,
    upper: hit.upper,
    safeAmount: hit.lower,
    loss,
  };
}

/**
 * 基于每周总投入工时与年假天数推算客观 WLB 参考分（1-10）
 * @param {number} weeklyTotalHours 含通勤每周总投入时长（小时）
 * @param {number} annualLeaveDays 年假天数
 * @returns {number}
 */
export function calcObjectiveWlbScore(weeklyTotalHours, annualLeaveDays = 5) {
  const hours = toNonNegative(weeklyTotalHours, 40);
  const leave = toNonNegative(annualLeaveDays, 5);
  const leaveBonus = Math.min(1, Math.max(-0.5, (leave - 5) * 0.06));
  const raw = 10 - Math.max(0, hours - 38) * 0.22 + leaveBonus;
  const clamped = Math.min(10, Math.max(1, raw));
  return Math.round(clamped * 10) / 10;
}

function computeCoreTaxAndNet(params) {
  const {
    annualBaseSalary,
    annualAllowance,
    bonusSeparate,
    bonusCombined,
    equityBuyback,
    signOnBonus,
    annualPersonalSocial,
    annualPersonalHousing,
    annualBilateralHousing,
    annualCompanyHousing,
    annualSpecialDeduction,
    equityTaxMode,
  } = params;

  const grossAnnualCash =
    annualBaseSalary + annualAllowance + bonusSeparate + bonusCombined + equityBuyback + signOnBonus;
  const grossTotalPackage = grossAnnualCash + annualCompanyHousing;

  const deductions =
    ANNUAL_BASIC_DEDUCTION + annualPersonalSocial + annualPersonalHousing + annualSpecialDeduction;

  const equityCombined = equityTaxMode === 'combined' ? equityBuyback : 0;
  const equityTax = equityTaxMode === 'separate' ? calcComprehensiveTax(equityBuyback) : 0;

  const comprehensiveGross =
    annualBaseSalary + annualAllowance + bonusCombined + signOnBonus + equityCombined;
  const taxableComprehensiveIncome = Math.max(0, comprehensiveGross - deductions);
  const comprehensiveTax = calcComprehensiveTax(taxableComprehensiveIncome);
  const separateBonusTax = calcSeparateBonusTax(bonusSeparate);
  const totalTax = round2(comprehensiveTax + separateBonusTax + equityTax);

  const annualAfterTaxCash = round2(
    grossAnnualCash - annualPersonalSocial - annualPersonalHousing - totalTax
  );
  const annualNetTotal = round2(annualAfterTaxCash + annualBilateralHousing);

  return {
    grossAnnualCash: round2(grossAnnualCash),
    grossTotalPackage: round2(grossTotalPackage),
    deductions: round2(deductions),
    taxableComprehensiveIncome: round2(taxableComprehensiveIncome),
    comprehensiveTax: round2(comprehensiveTax),
    separateBonusTax: round2(separateBonusTax),
    equityTax: round2(equityTax),
    totalTax,
    annualAfterTaxCash,
    annualNetTotal,
  };
}

/**
 * 综合计算单份 Offer 的社保、公积金、个税、收益与工时时薪
 * @param {object} offer
 * @param {{ equityTaxMode?: 'separate' | 'combined' }} options
 */
export function calculateOfferFinancials(offer, options = {}) {
  const equityTaxMode = options.equityTaxMode === 'combined' ? 'combined' : 'separate';

  const baseSalary = toNonNegative(offer.baseSalary, 0);
  const housingBase = toNonNegative(offer.housingBase, 0);
  const housingPersonalRate = toNonNegative(offer.housingPersonalRate, 0);
  const housingCompanyRate = toNonNegative(offer.housingCompanyRate, 0);

  const pensionBase = toNonNegative(offer.pensionBase, 0);
  const pensionRate = toNonNegative(offer.pensionRate, 0);
  const medicalBase = toNonNegative(offer.medicalBase, 0);
  const medicalRate = toNonNegative(offer.medicalRate, 0);
  const maternityBase = toNonNegative(offer.maternityBase, 0);
  const maternityRate = toNonNegative(offer.maternityRate, 0);
  const unemploymentBase = toNonNegative(offer.unemploymentBase, 0);
  const unemploymentRate = toNonNegative(offer.unemploymentRate, 0);

  const bonusSeparate = toNonNegative(offer.bonusSeparate, 0);
  const bonusCombined = toNonNegative(offer.bonusCombined, 0);
  const equityBuyback = toNonNegative(offer.equityBuyback, 0);
  const signOnBonus = toNonNegative(offer.signOnBonus, 0);

  const monthlyAllowance = toNonNegative(offer.monthlyAllowance, 0);
  const specialDeduction = toNonNegative(offer.specialDeduction, 0);
  const monthlyLivingCost = toNonNegative(offer.monthlyLivingCost, 0);

  // 月度与年度个人社保
  const pensionMonthly = round2(pensionBase * (pensionRate / 100));
  const medicalMonthly = round2(medicalBase * (medicalRate / 100));
  const maternityMonthly = round2(maternityBase * (maternityRate / 100));
  const unemploymentMonthly = round2(unemploymentBase * (unemploymentRate / 100));
  const annualPension = round2(pensionMonthly * 12);
  const annualMedical = round2(medicalMonthly * 12);
  const annualMaternity = round2(maternityMonthly * 12);
  const annualUnemployment = round2(unemploymentMonthly * 12);
  const monthlyPersonalSocial = round2(
    pensionMonthly + medicalMonthly + maternityMonthly + unemploymentMonthly
  );
  const annualPersonalSocial = round2(monthlyPersonalSocial * 12);

  // 月度与年度公积金
  const monthlyPersonalHousing = round2(housingBase * (housingPersonalRate / 100));
  const monthlyCompanyHousing = round2(housingBase * (housingCompanyRate / 100));
  const monthlyBilateralHousing = round2(monthlyPersonalHousing + monthlyCompanyHousing);
  const annualPersonalHousing = round2(monthlyPersonalHousing * 12);
  const annualCompanyHousing = round2(monthlyCompanyHousing * 12);
  const annualBilateralHousing = round2(monthlyBilateralHousing * 12);

  const annualBaseSalary = round2(baseSalary * 12);
  const annualAllowance = round2(monthlyAllowance * 12);
  const annualSpecialDeduction = round2(specialDeduction * 12);
  const annualLivingCost = round2(monthlyLivingCost * 12);

  const baseCoreParams = {
    annualBaseSalary,
    annualAllowance,
    bonusSeparate,
    bonusCombined,
    equityBuyback,
    signOnBonus,
    annualPersonalSocial,
    annualPersonalHousing,
    annualBilateralHousing,
    annualCompanyHousing,
    annualSpecialDeduction,
    equityTaxMode,
  };

  const currentResult = computeCoreTaxAndNet(baseCoreParams);

  // 剔除一次性当年签字费后的次年常态综合净收益
  const steadyResult =
    signOnBonus > 0
      ? computeCoreTaxAndNet({ ...baseCoreParams, signOnBonus: 0 })
      : currentResult;

  const steadyStateNetTotal = steadyResult.annualNetTotal;
  const signOnShare =
    currentResult.grossAnnualCash > 0 ? signOnBonus / currentResult.grossAnnualCash : 0;
  const annualNetSavings = round2(currentResult.annualNetTotal - annualLivingCost);

  // 年终奖盲区与最优计税方式对比
  const blindSpot = checkBonusBlindSpot(bonusSeparate);
  const totalBonus = bonusSeparate + bonusCombined;
  let bonusTaxAdvice = null;
  if (totalBonus > 0) {
    const allSepTax = computeCoreTaxAndNet({
      ...baseCoreParams,
      bonusSeparate: totalBonus,
      bonusCombined: 0,
    }).totalTax;
    const allCombTax = computeCoreTaxAndNet({
      ...baseCoreParams,
      bonusSeparate: 0,
      bonusCombined: totalBonus,
    }).totalTax;
    const diff = round2(allSepTax - allCombTax);
    if (Math.abs(diff) > 100) {
      if (diff > 0 && bonusSeparate > 0) {
        bonusTaxAdvice = {
          recommendedMode: 'combined',
          savingAmount: diff,
          message: `年终奖全部「并入综合所得」预计比全部单独计税可少缴个税约 ¥${Math.round(diff).toLocaleString('zh-CN')}`,
        };
      } else if (diff < 0 && bonusCombined > 0) {
        bonusTaxAdvice = {
          recommendedMode: 'separate',
          savingAmount: Math.abs(diff),
          message: `年终奖全部「单独计税」预计比全部并入工资可少缴个税约 ¥${Math.round(Math.abs(diff)).toLocaleString('zh-CN')}`,
        };
      }
    }
  }

  // 工时与真实时薪
  const workDaysPerWeek = Math.max(0.5, toNonNegative(offer.workDaysPerWeek, 5));
  const dailyWorkHours = Math.max(0.5, toNonNegative(offer.dailyWorkHours, 8));
  const commuteMinutesOneWay = toNonNegative(offer.commuteMinutesOneWay, 0);
  const annualLeaveDays = toNonNegative(offer.annualLeaveDays, 5);

  const annualWorkDays = Math.max(1, workDaysPerWeek * 52 - 11 - annualLeaveDays);
  const dailyCommuteHours = (commuteMinutesOneWay * 2) / 60;
  const weeklyWorkHours = round2(workDaysPerWeek * dailyWorkHours);
  const weeklyTotalHours = round2(workDaysPerWeek * (dailyWorkHours + dailyCommuteHours));
  const annualWorkHoursNoCommute = round2(annualWorkDays * dailyWorkHours);
  const annualWorkHoursWithCommute = round2(annualWorkDays * (dailyWorkHours + dailyCommuteHours));

  const hourlyRateNoCommute = round2(currentResult.annualNetTotal / annualWorkHoursNoCommute);
  const hourlyRateWithCommute = round2(currentResult.annualNetTotal / annualWorkHoursWithCommute);
  const objectiveWlb = calcObjectiveWlbScore(weeklyTotalHours, annualLeaveDays);

  // 风险与优化预警清单
  const warnings = [];
  if (blindSpot.inBlindSpot) {
    warnings.push({
      type: 'blind-spot',
      severity: 'high',
      title: '年终奖落入单独计税盲区',
      detail: `当前单独计税年终奖 ¥${bonusSeparate.toLocaleString('zh-CN')} 处于 (${blindSpot.lower.toLocaleString('zh-CN')}, ${blindSpot.upper.toLocaleString('zh-CN')}] 盲区，实得反而比发放 ¥${blindSpot.safeAmount.toLocaleString('zh-CN')} 少约 ¥${blindSpot.loss.toLocaleString('zh-CN')}。`,
    });
  }
  if (bonusTaxAdvice) {
    warnings.push({
      type: 'bonus-tax',
      severity: 'info',
      title: '年终奖计税方式可优化',
      detail: bonusTaxAdvice.message,
    });
  }
  if (signOnShare >= 0.08) {
    warnings.push({
      type: 'sign-on',
      severity: 'medium',
      title: '签字费一次性占比较高',
      detail: `当年签字费占现金总包 ${(signOnShare * 100).toFixed(1)}%，次年常态综合净收益将回落至 ¥${Math.round(steadyStateNetTotal).toLocaleString('zh-CN')}。`,
    });
  }
  if (weeklyTotalHours >= 60) {
    warnings.push({
      type: 'overload',
      severity: 'high',
      title: '每周总投入工时过长',
      detail: `工作与通勤每周合计约 ${weeklyTotalHours.toFixed(1)} 小时（≥60h 警戒线），长期健康与可持续性风险较高。`,
    });
  }

  return {
    annualPension,
    annualMedical,
    annualMaternity,
    annualUnemployment,
    monthlyPersonalSocial,
    annualPersonalSocial,
    monthlyPersonalHousing,
    monthlyCompanyHousing,
    monthlyBilateralHousing,
    annualPersonalHousing,
    annualCompanyHousing,
    annualBilateralHousing,
    annualBaseSalary,
    annualAllowance,
    annualSpecialDeduction,
    annualLivingCost,
    ...currentResult,
    steadyStateNetTotal,
    signOnShare: round2(signOnShare),
    annualNetSavings,
    blindSpot,
    bonusTaxAdvice,
    annualWorkDays: round2(annualWorkDays),
    dailyCommuteHours: round2(dailyCommuteHours),
    weeklyWorkHours,
    weeklyTotalHours,
    annualWorkHoursNoCommute,
    annualWorkHoursWithCommute,
    hourlyRateNoCommute,
    hourlyRateWithCommute,
    objectiveWlb,
    warnings,
  };
}

/**
 * 基于「平均每3年涨薪金额（线性增长）」推演未来 N 年的逐年年薪与累计薪资
 * @param {object} offer
 * @param {{ years?: number, equityTaxMode?: 'separate' | 'combined' }} options
 */
export function projectOfferGrowth(offer, options = {}) {
  const rawYears = Math.round(Number(options.years));
  const years = Number.isFinite(rawYears) ? Math.min(30, Math.max(1, rawYears)) : 10;
  const equityTaxMode = options.equityTaxMode === 'combined' ? 'combined' : 'separate';

  const raiseAmountPer3Years = toNonNegative(offer.raiseAmountPer3Years, 0);
  const annualRaiseAmount = round2(raiseAmountPer3Years / 3);

  const steadyBaseFin = calculateOfferFinancials({ ...offer, signOnBonus: 0 }, { equityTaxMode });
  const scalableGross0 = Math.max(0, steadyBaseFin.grossTotalPackage - steadyBaseFin.annualAllowance);

  const timeline = [];
  let cumulativeGrossCash = 0;
  let cumulativeGrossTotal = 0;
  let cumulativeNetTotal = 0;
  let cumulativeAfterTaxCash = 0;
  let cumulativeBilateralHousing = 0;
  let cumulativeNetAssets = 0;

  for (let year = 1; year <= years; year += 1) {
    const addedAnnual = raiseAmountPer3Years * ((year - 1) / 3);
    const linearScale = scalableGross0 > 0 ? (scalableGross0 + addedAnnual) / scalableGross0 : 1;

    const yearOffer =
      scalableGross0 > 0
        ? {
            ...offer,
            baseSalary: toNonNegative(offer.baseSalary, 0) * linearScale,
            housingBase: toNonNegative(offer.housingBase, 0) * linearScale,
            pensionBase: toNonNegative(offer.pensionBase, 0) * linearScale,
            medicalBase: toNonNegative(offer.medicalBase, 0) * linearScale,
            maternityBase: toNonNegative(offer.maternityBase, 0) * linearScale,
            unemploymentBase: toNonNegative(offer.unemploymentBase, 0) * linearScale,
            bonusSeparate: toNonNegative(offer.bonusSeparate, 0) * linearScale,
            bonusCombined: toNonNegative(offer.bonusCombined, 0) * linearScale,
            equityBuyback: toNonNegative(offer.equityBuyback, 0) * linearScale,
            signOnBonus: year === 1 ? toNonNegative(offer.signOnBonus, 0) : 0,
          }
        : {
            ...offer,
            baseSalary: addedAnnual / 12,
            signOnBonus: year === 1 ? toNonNegative(offer.signOnBonus, 0) : 0,
          };

    const fin = calculateOfferFinancials(yearOffer, { equityTaxMode });
    cumulativeGrossCash = round2(cumulativeGrossCash + fin.grossAnnualCash);
    cumulativeGrossTotal = round2(cumulativeGrossTotal + fin.grossTotalPackage);
    cumulativeNetTotal = round2(cumulativeNetTotal + fin.annualNetTotal);
    cumulativeAfterTaxCash = round2(cumulativeAfterTaxCash + fin.annualAfterTaxCash);
    cumulativeBilateralHousing = round2(cumulativeBilateralHousing + fin.annualBilateralHousing);
    cumulativeNetAssets = round2(cumulativeNetAssets + fin.annualNetSavings);

    timeline.push({
      year,
      multiplier: Math.round((linearScale + Number.EPSILON) * 10000) / 10000,
      grossAnnualCash: fin.grossAnnualCash,
      grossTotalPackage: fin.grossTotalPackage,
      annualAfterTaxCash: fin.annualAfterTaxCash,
      annualBilateralHousing: fin.annualBilateralHousing,
      annualNetTotal: fin.annualNetTotal,
      annualNetSavings: fin.annualNetSavings,
      totalTax: fin.totalTax,
      cumulativeGrossCash,
      cumulativeGrossTotal,
      cumulativeNetTotal,
      cumulativeAfterTaxCash,
      cumulativeBilateralHousing,
      cumulativeNetAssets,
    });
  }

  return {
    years,
    raiseAmountPer3Years,
    annualRaiseAmount,
    timeline,
    year1: timeline[0],
    finalYear: timeline[timeline.length - 1],
  };
}
