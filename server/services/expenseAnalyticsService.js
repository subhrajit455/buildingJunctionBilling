const Expense = require('../models/Expense');
const { round } = require('../utils/money');
const { buildPaymentStatusStages, getDateFilter, serializeExpense } = require('./expenseService');

const rangeOptions = {
  '7d': { unit: 'day', count: 7 },
  '30d': { unit: 'day', count: 30 },
  '6m': { unit: 'month', count: 6 },
  '12m': { unit: 'month', count: 12 },
};

const startOfUtcDay = (date) => {
  const result = new Date(date);
  result.setUTCHours(0, 0, 0, 0);
  return result;
};

const getExpenseRange = (range, now = new Date()) => {
  const config = rangeOptions[range];
  if (!config) {
    throw Object.assign(new Error('Range must be one of 7d, 30d, 6m, or 12m'), { statusCode: 400 });
  }
  const start = startOfUtcDay(now);
  if (config.unit === 'day') start.setUTCDate(start.getUTCDate() - config.count + 1);
  else {
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - config.count + 1);
  }
  return { start, end: new Date(now), unit: config.unit, count: config.count };
};

const periodKey = (date, unit) => {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  if (unit === 'month') return `${year}-${month}`;
  return `${year}-${month}-${String(date.getUTCDate()).padStart(2, '0')}`;
};

const buildPeriodKeys = ({ start, end, unit }) => {
  const cursor = new Date(start);
  const keys = [];
  if (unit === 'month') cursor.setUTCDate(1);
  while (cursor <= end) {
    keys.push(periodKey(cursor, unit));
    if (unit === 'month') cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    else cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return keys;
};

const formatPeriodLabel = (key, unit) => {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day || 1, 12));
  return new Intl.DateTimeFormat('en-IN', unit === 'month'
    ? { month: 'short', year: '2-digit', timeZone: 'UTC' }
    : { day: 'numeric', month: 'short', timeZone: 'UTC' }
  ).format(date);
};

const serializeRows = (rows, now) => rows.map((row) => serializeExpense(row, now));

const getExpenseOverview = async (range = '12m', now = new Date()) => {
  const period = getExpenseRange(range, now);
  const today = startOfUtcDay(now);
  const nextThirtyDays = new Date(today);
  nextThirtyDays.setUTCDate(nextThirtyDays.getUTCDate() + 30);
  const currentMonthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const rollingYearStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));
  const periodFilter = { status: 'active', date: { $gte: period.start, $lte: period.end } };
  const activeStage = { $match: { status: 'active', date: { $lte: now } } };
  const balanceFields = {
    $addFields: {
      paidAmount: { $ifNull: ['$paidAmount', 0] },
      remainingAmount: { $max: [0, { $subtract: ['$amount', { $ifNull: ['$paidAmount', 0] }] }] },
      overdue: {
        $and: [
          { $ne: [{ $ifNull: ['$dueDate', null] }, null] },
          { $lt: ['$dueDate', today] },
          { $lt: [{ $ifNull: ['$paidAmount', 0] }, '$amount'] },
        ],
      },
    },
  };
  const periodFormat = period.unit === 'month' ? '%Y-%m' : '%Y-%m-%d';
  const timezone = 'UTC';
  const [
    summaryRows,
    trendRows,
    categoryRows,
    statusRows,
    monthlyCategoryRows,
    topCategoryRows,
    recentRows,
    upcomingRows,
    overdueRows,
    highestRows,
  ] = await Promise.all([
    Expense.aggregate([
      activeStage,
      balanceFields,
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$amount' },
          paidExpenses: { $sum: '$paidAmount' },
          pendingBalance: {
            $sum: { $cond: [{ $and: [{ $gt: ['$remainingAmount', 0] }, { $eq: ['$overdue', false] }] }, '$remainingAmount', 0] },
          },
          overdueBalance: { $sum: { $cond: ['$overdue', '$remainingAmount', 0] } },
          currentMonthAmount: { $sum: { $cond: [{ $gte: ['$date', currentMonthStart] }, '$amount', 0] } },
          rollingYearAmount: { $sum: { $cond: [{ $gte: ['$date', rollingYearStart] }, '$amount', 0] } },
          expenseCount: { $sum: 1 },
        },
      },
    ]),
    Expense.aggregate([
      { $match: periodFilter },
      {
        $group: {
          _id: { $dateToString: { format: periodFormat, date: '$date', timezone } },
          amount: { $sum: '$amount' },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Expense.aggregate([
      { $match: periodFilter },
      { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { amount: -1, _id: 1 } },
    ]),
    Expense.aggregate([
      { $match: periodFilter },
      ...buildPaymentStatusStages(now),
      { $group: { _id: '$effectivePaymentStatus', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Expense.aggregate([
      { $match: periodFilter },
      {
        $group: {
          _id: {
            period: { $dateToString: { format: '%Y-%m', date: '$date', timezone } },
            category: '$category',
          },
          amount: { $sum: '$amount' },
        },
      },
      { $sort: { '_id.period': 1 } },
    ]),
    Expense.aggregate([
      { $match: periodFilter },
      { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { amount: -1, _id: 1 } },
      { $limit: 5 },
    ]),
    Expense.find({ status: 'active' }).sort({ date: -1, createdAt: -1 }).limit(8).lean(),
    Expense.find({
      status: 'active',
      dueDate: { $gte: today, $lte: nextThirtyDays },
      $expr: { $lt: [{ $ifNull: ['$paidAmount', 0] }, '$amount'] },
    }).sort({ dueDate: 1 }).limit(10).lean(),
    Expense.find({
      status: 'active',
      dueDate: { $lt: today },
      $expr: { $lt: [{ $ifNull: ['$paidAmount', 0] }, '$amount'] },
    }).sort({ dueDate: 1 }).limit(10).lean(),
    Expense.find(periodFilter).sort({ amount: -1, date: -1 }).limit(10).lean(),
  ]);

  const summary = summaryRows[0] || {};
  const periodKeys = buildPeriodKeys(period);
  const trendMap = new Map(trendRows.map((row) => [row._id, round(row.amount, 2)]));
  const monthlyTrend = periodKeys.map((key) => ({
    period: key,
    label: formatPeriodLabel(key, period.unit),
    amount: trendMap.get(key) || 0,
  }));
  const categorySet = topCategoryRows.map(({ _id }) => _id);
  const categoryByMonth = new Map();
  for (const row of monthlyCategoryRows) {
    if (!categorySet.includes(row._id.category)) continue;
    if (!categoryByMonth.has(row._id.period)) categoryByMonth.set(row._id.period, {});
    categoryByMonth.get(row._id.period)[row._id.category] = round(row.amount, 2);
  }
  const monthlyCategoryComparison = [...new Set(periodKeys.map((key) => key.slice(0, 7)))].map((month) => ({
    period: month,
    label: formatPeriodLabel(month, 'month'),
    ...(categoryByMonth.get(month) || {}),
  }));
  const serializeCategoryRows = (rows) =>
    rows.map(({ _id, amount, count }) => ({ name: _id, amount: round(amount, 2), count }));

  return {
    range,
    granularity: period.unit,
    startDate: period.start.toISOString(),
    endDate: period.end.toISOString(),
    kpis: {
      totalExpenses: round(summary.totalAmount || 0, 2),
      currentMonthExpenses: round(summary.currentMonthAmount || 0, 2),
      paidExpenses: round(summary.paidExpenses || 0, 2),
      pendingExpenses: round(summary.pendingBalance || 0, 2),
      overdueExpenses: round(summary.overdueBalance || 0, 2),
      averageMonthlyExpenses: round(round(summary.rollingYearAmount || 0, 2) / 12, 2),
      expenseCount: summary.expenseCount || 0,
    },
    monthlyTrend,
    categoryDistribution: serializeCategoryRows(categoryRows),
    paymentStatusDistribution: serializeCategoryRows(statusRows),
    monthlyCategoryComparison,
    comparisonCategories: categorySet,
    topCategories: serializeCategoryRows(topCategoryRows),
    recentExpenses: serializeRows(recentRows, now),
    upcomingDueDates: serializeRows(upcomingRows, now),
    overdueAlerts: serializeRows(overdueRows, now),
    highestExpenses: serializeRows(highestRows, now),
  };
};

const buildReportMatch = (query) => {
  const filter = { status: 'active', ...getDateFilter(query) };
  if (query.category) filter.category = query.category;
  if (query.paymentMethod) filter.paymentMethod = query.paymentMethod;
  if (query.payee?.trim()) {
    const escaped = query.payee.trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    filter.payee = new RegExp(escaped, 'i');
  }
  return filter;
};

const getExpenseReport = async (query = {}, now = new Date()) => {
  const match = buildReportMatch(query);
  const from = query.from ? new Date(`${query.from}T00:00:00.000Z`) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const to = query.to ? new Date(`${query.to}T23:59:59.999Z`) : new Date(now);
  match.date = { $gte: from, $lte: to };
  const reportStages = (reportMatch) => [
    { $match: reportMatch },
    ...buildPaymentStatusStages(now),
    ...(query.paymentStatus ? [{ $match: { effectivePaymentStatus: query.paymentStatus } }] : []),
  ];

  const [summaryResult, monthlyTrend, byCategory, byVendor, statusRows, rows] = await Promise.all([
    Expense.aggregate([
      ...reportStages(match),
      {
        $addFields: {
          paidAmount: { $ifNull: ['$paidAmount', 0] },
          remainingAmount: { $max: [0, { $subtract: ['$amount', { $ifNull: ['$paidAmount', 0] }] }] },
        },
      },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$amount' },
          paidAmount: { $sum: '$paidAmount' },
          remainingAmount: { $sum: '$remainingAmount' },
          count: { $sum: 1 },
        },
      },
    ]).then((result) => result[0] || {}),
    Expense.aggregate([
      ...reportStages(match),
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date', timezone: 'UTC' } }, amount: { $sum: '$amount' } } },
      { $sort: { _id: 1 } },
    ]),
    Expense.aggregate([
      ...reportStages(match),
      { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { amount: -1, _id: 1 } },
    ]),
    Expense.aggregate([
      ...reportStages(match),
      { $group: { _id: { $cond: [{ $eq: ['$payee', ''] }, 'Unspecified', '$payee'] }, amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { amount: -1, _id: 1 } },
    ]),
    Expense.aggregate([
      { $match: match },
      ...buildPaymentStatusStages(now),
      ...(query.paymentStatus ? [{ $match: { effectivePaymentStatus: query.paymentStatus } }] : []),
      { $group: { _id: '$effectivePaymentStatus', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Expense.aggregate([
      ...reportStages(match),
      { $sort: { date: -1, createdAt: -1 } },
      { $limit: 5000 },
    ]),
  ]);
  const summary = summaryResult || {};

  const rangeStart = startOfUtcDay(from);
  const rangeEnd = startOfUtcDay(to);
  const dayCount = Math.max(1, Math.round((rangeEnd - rangeStart) / 86400000) + 1);
  const previousTo = new Date(from.getTime() - 1);
  const previousFrom = new Date(from.getTime() - dayCount * 86400000);
  const previousMatch = { ...match, date: { $gte: previousFrom, $lte: previousTo } };
  const [previous = {}] = await Expense.aggregate([
    ...reportStages(previousMatch),
    { $group: { _id: null, amount: { $sum: '$amount' } } },
  ]);
  const totalAmount = round(summary.totalAmount || 0, 2);
  const previousAmount = round(previous.amount || 0, 2);
  const comparisonDelta = round(totalAmount - previousAmount, 2);

  return {
    filters: {
      from: from.toISOString(),
      to: to.toISOString(),
      category: query.category || '',
      payee: query.payee || '',
      paymentStatus: query.paymentStatus || '',
    },
    summary: {
      totalAmount,
      paidAmount: round(summary.paidAmount || 0, 2),
      remainingAmount: round(summary.remainingAmount || 0, 2),
      expenseCount: summary.count || 0,
    },
    previousPeriod: {
      from: previousFrom.toISOString(),
      to: previousTo.toISOString(),
      totalAmount: previousAmount,
      changeAmount: comparisonDelta,
      changePercent: previousAmount > 0 ? round((comparisonDelta / previousAmount) * 100, 2) : null,
    },
    monthlySummary: monthlyTrend.map(({ _id, amount }) => ({ month: _id, amount: round(amount, 2) })),
    categorySpending: byCategory.map(({ _id, amount, count }) => ({ name: _id, amount: round(amount, 2), count })),
    vendorSpending: byVendor.map(({ _id, amount, count }) => ({ name: _id, amount: round(amount, 2), count })),
    paymentStatusReport: statusRows.map(({ _id, amount, count }) => ({ name: _id, amount: round(amount, 2), count })),
    records: serializeRows(rows, now),
    recordsTruncated: rows.length === 5000,
  };
};

module.exports = {
  getExpenseRange,
  buildPeriodKeys,
  getExpenseOverview,
  getExpenseReport,
};
