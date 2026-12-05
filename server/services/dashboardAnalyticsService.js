const Sale = require('../models/Sale');
const Purchase = require('../models/Purchase');
const Expense = require('../models/Expense');
const { round, sumRounded } = require('../utils/money');

const RANGE_CONFIG = {
  '7d': { unit: 'day', count: 7 },
  '30d': { unit: 'day', count: 30 },
  '6m': { unit: 'month', count: 6 },
  '12m': { unit: 'month', count: 12 },
};

const getTimeZone = () =>
  process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const getRangeBounds = (range, now = new Date()) => {
  const config = RANGE_CONFIG[range];
  if (!config) {
    const error = new Error('Range must be one of 7d, 30d, 6m, or 12m');
    error.statusCode = 400;
    throw error;
  }

  const end = new Date(now);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  if (config.unit === 'day') {
    start.setDate(start.getDate() - config.count + 1);
  } else {
    start.setDate(1);
    start.setMonth(start.getMonth() - config.count + 1);
  }

  return {
    start,
    end,
    unit: config.unit,
    timeZone: getTimeZone(),
  };
};

const periodKey = (date, unit) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  if (unit === 'month') return `${year}-${month}`;
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const buildPeriodKeys = (start, end, unit) => {
  const keys = [];
  const cursor = new Date(start);

  if (unit === 'month') cursor.setDate(1);
  while (cursor <= end) {
    keys.push(periodKey(cursor, unit));
    if (unit === 'month') cursor.setMonth(cursor.getMonth() + 1);
    else cursor.setDate(cursor.getDate() + 1);
  }

  return keys;
};

const formatPeriodLabel = (key, unit) => {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day || 1, 12);
  const options =
    unit === 'month'
      ? { month: 'short', year: '2-digit' }
      : { day: 'numeric', month: 'short' };

  return new Intl.DateTimeFormat('en-IN', options).format(date);
};

const groupByPeriod = (unit, timeZone, valueField) => [
  {
    $group: {
      _id: {
        $dateToString: {
          format: unit === 'month' ? '%Y-%m' : '%Y-%m-%d',
          date: '$date',
          timezone: timeZone,
        },
      },
      amount: { $sum: valueField },
    },
  },
  { $sort: { _id: 1 } },
];

const getDashboardAnalytics = async (range = '12m', now = new Date()) => {
  const { start, end, unit, timeZone } = getRangeBounds(range, now);
  const dateFilter = { date: { $gte: start, $lte: end } };

  const [sales, purchases, expenses] = await Promise.all([
    Sale.aggregate([
      { $match: dateFilter },
      ...groupByPeriod(unit, timeZone, '$grandTotal'),
    ]),
    Purchase.aggregate([
      { $match: { ...dateFilter, status: { $ne: 'cancelled' } } },
      ...groupByPeriod(unit, timeZone, '$grandTotal'),
    ]),
    Expense.aggregate([
      { $match: { ...dateFilter, status: 'active' } },
      ...groupByPeriod(unit, timeZone, '$amount'),
    ]),
  ]);

  const periods = buildPeriodKeys(start, end, unit);
  const byPeriod = (rows) => new Map(rows.map(({ _id, amount }) => [_id, amount]));
  const salesByPeriod = byPeriod(sales);
  const purchasesByPeriod = byPeriod(purchases);
  const expensesByPeriod = byPeriod(expenses);

  const revenueTrend = periods.map((period) => ({
    period,
    label: formatPeriodLabel(period, unit),
    revenue: round(salesByPeriod.get(period) || 0, 2),
  }));
  const total = (rows, field) => sumRounded(rows.map((row) => row[field]));
  const salesRevenue = total(revenueTrend, 'revenue');
  const purchaseSpend = sumRounded(
    periods.map((period) => round(purchasesByPeriod.get(period) || 0, 2))
  );
  const otherExpenses = sumRounded(
    periods.map((period) => round(expensesByPeriod.get(period) || 0, 2))
  );

  return {
    range,
    granularity: unit,
    startDate: start.toISOString(),
    endDate: end.toISOString(),
    revenueTrend,
    financialComparison: [
      { name: 'Sales Revenue', amount: salesRevenue },
      { name: 'Purchase Spend', amount: purchaseSpend },
      { name: 'Other Expenses', amount: otherExpenses },
    ],
  };
};

module.exports = {
  RANGE_CONFIG,
  getDashboardAnalytics,
  getRangeBounds,
};
