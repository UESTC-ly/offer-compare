/**
 * 基准模板、城市社保公积金参考基数与作息模板
 */

export const OFFER_COLORS = [
  '#2563EB', // 皇家蓝
  '#0E9F6E', // 翡翠绿
  '#D97706', // 琥珀橙
  '#7C3AED', // 紫罗兰
  '#DC2626', // 绯红
  '#0284C7', // 天青
];

/**
 * 严格保持截图默认 17 项字段与默认值
 */
export function createDefaultOffer(overrides = {}) {
  return {
    id: overrides.id || `offer-${Math.random().toString(36).slice(2, 8)}`,
    name: 'Offer 1',
    cityKey: '',
    // 基本薪资
    baseSalary: 20000,
    raiseAmountPer3Years: 30000,
    // 公积金
    housingBase: 20000,
    housingPersonalRate: 12,
    housingCompanyRate: 12,
    // 社保
    pensionBase: 20000,
    pensionRate: 8,
    medicalBase: 20000,
    medicalRate: 2,
    maternityBase: 20000,
    maternityRate: 0,
    unemploymentBase: 20000,
    unemploymentRate: 0.5,
    // 年终奖 & 其他
    bonusSeparate: 0,
    bonusCombined: 0,
    equityBuyback: 0,
    signOnBonus: 0,
    // 补充津贴、专项扣除与生活成本
    monthlyAllowance: 0,
    specialDeduction: 0,
    monthlyLivingCost: 0,
    // 工作强度与时间成本
    workDaysPerWeek: 5,
    dailyWorkHours: 8,
    commuteMinutesOneWay: 30,
    annualLeaveDays: 10,
    wlbSubjective: 8,
    // 未来发展与综合软实力 (1-10)
    growthTech: 6,
    growthBrand: 6,
    growthPromotion: 6,
    stability: 8,
    teamCulture: 8,
    cityFit: 8,
    ...overrides,
  };
}

/**
 * 默认并排对比的 2 份干净基线 Offer（Offer 1 / Offer 2）
 */
export function createInitialOffers() {
  return [
    createDefaultOffer({ id: 'offer-1', name: 'Offer 1' }),
    createDefaultOffer({ id: 'offer-2', name: 'Offer 2' }),
  ];
}

/** 城市五险一金参考上下限（方便快捷填充，可按实际继续微调） */
export const CITY_PRESETS = {
  beijing: {
    key: 'beijing',
    label: '北京参考基数',
    socialMin: 6821,
    socialMax: 35283,
    housingMin: 2420,
    housingMax: 35283,
    housingRate: 12,
    pensionRate: 8,
    medicalRate: 2,
    maternityRate: 0,
    unemploymentRate: 0.5,
    livingCost: 8500,
    note: '参考上限 35,283，公积金默认 12%，失业 0.5%',
  },
  shanghai: {
    key: 'shanghai',
    label: '上海参考基数',
    socialMin: 7384,
    socialMax: 36921,
    housingMin: 2690,
    housingMax: 36921,
    housingRate: 7,
    pensionRate: 8,
    medicalRate: 2,
    maternityRate: 0,
    unemploymentRate: 0.5,
    livingCost: 8500,
    note: '参考上限 36,921，基本公积金默认 7%',
  },
  shenzhen: {
    key: 'shenzhen',
    label: '深圳参考基数',
    socialMin: 3523,
    socialMax: 26421,
    housingMin: 2360,
    housingMax: 43659,
    housingRate: 5,
    pensionRate: 8,
    medicalRate: 2,
    maternityRate: 0,
    unemploymentRate: 0.2,
    livingCost: 7500,
    note: '高企常按 5%~12% 缴存公积金，一档医保 2%',
  },
  hangzhou: {
    key: 'hangzhou',
    label: '杭州参考基数',
    socialMin: 4812,
    socialMax: 24930,
    housingMin: 2490,
    housingMax: 40698,
    housingRate: 12,
    pensionRate: 8,
    medicalRate: 2,
    maternityRate: 0,
    unemploymentRate: 0.5,
    livingCost: 6500,
    note: '参考上限 24,930/40,698，公积金常见 12%',
  },
  chengdu: {
    key: 'chengdu',
    label: '成都参考基数',
    socialMin: 4511,
    socialMax: 22555,
    housingMin: 2100,
    housingMax: 29354,
    housingRate: 12,
    pensionRate: 8,
    medicalRate: 2,
    maternityRate: 0,
    unemploymentRate: 0.4,
    livingCost: 4500,
    note: '参考上限 22,555/29,354，生活成本显著更低',
  },
};

/** 快捷作息模板 */
export const SCHEDULE_PRESETS = [
  { key: '955', label: '955 (5天×8h)', workDaysPerWeek: 5, dailyWorkHours: 8, wlbSubjective: 9 },
  { key: '965', label: '965 (5天×9h)', workDaysPerWeek: 5, dailyWorkHours: 9, wlbSubjective: 7 },
  { key: '1075', label: '1075 (5天×9h)', workDaysPerWeek: 5, dailyWorkHours: 9, wlbSubjective: 7 },
  { key: 'bigsmall', label: '大小周 (5.5天×10h)', workDaysPerWeek: 5.5, dailyWorkHours: 10, wlbSubjective: 4 },
  { key: '996', label: '996 (6天×11h)', workDaysPerWeek: 6, dailyWorkHours: 11, wlbSubjective: 2 },
];
