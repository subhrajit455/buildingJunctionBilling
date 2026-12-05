const crypto = require('crypto');
const mongoose = require('mongoose');
const Expense = require('../models/Expense');
const ExpensePayment = require('../models/ExpensePayment');
const { calculateExpensePaymentState, round, sumRounded } = require('../utils/money');
const { getActiveExpenseCategory } = require('./expenseCategoryService');

const paymentMethods = ['Cash', 'Bank Transfer', 'UPI', 'Debit Card', 'Credit Card', 'Card', 'Cheque', 'Other'];
const serviceError = (message, statusCode) => Object.assign(new Error(message), { statusCode });

const parseDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00.000Z`);
  return new Date(value);
};

const utcStartOfDay = (date = new Date()) => {
  const start = new Date(date);
  start.setUTCHours(0, 0, 0, 0);
  return start;
};

const getDateFilter = ({ from, to } = {}) => {
  const date = {};
  if (from) date.$gte = new Date(`${from}T00:00:00.000Z`);
  if (to) {
    const endExclusive = new Date(`${to}T00:00:00.000Z`);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    date.$lt = endExclusive;
  }
  return Object.keys(date).length ? { date } : {};
};

const normalizeExpense = (data) => {
  const amount = round(data.amount, 2);
  const paidAmount = round(data.paidAmount || 0, 2);
  const dueDate = data.dueDate ? parseDate(data.dueDate) : null;
  const balance = calculateExpensePaymentState({ amount, paidAmount, dueDate });

  return {
    ...data,
    title: String(data.title || '').trim(),
    amount,
    paidAmount,
    remainingAmount: balance.remainingAmount,
    paymentStatus: balance.paymentStatus === 'overdue' ? 'pending' : balance.paymentStatus,
    ...(data.date ? { date: parseDate(data.date) } : {}),
    dueDate,
    payee: String(data.payee || '').trim(),
    description: String(data.description || '').trim(),
    transactionReference: String(data.transactionReference || '').trim(),
    ...(data.receipt ? { receipt: { ...data.receipt } } : {}),
  };
};

const getExpensePaymentState = (expense, asOf = new Date()) =>
  calculateExpensePaymentState({
    amount: expense.amount,
    paidAmount: expense.paidAmount || 0,
    dueDate: expense.dueDate,
    asOf,
  });

const serializeExpense = (expense, asOf = new Date()) => ({
  ...expense,
  title: expense.title || '',
  paidAmount: round(expense.paidAmount || 0, 2),
  ...getExpensePaymentState(expense, asOf),
});

const escapeRegex = (text) => text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

const buildPaymentStatusStages = (asOf) => [
  {
    $addFields: {
      paidAmount: { $ifNull: ['$paidAmount', 0] },
      effectivePaymentStatus: {
        $switch: {
          branches: [
            { case: { $gte: [{ $ifNull: ['$paidAmount', 0] }, '$amount'] }, then: 'paid' },
            {
              case: {
                $and: [
                  { $ne: [{ $ifNull: ['$dueDate', null] }, null] },
                  { $lt: ['$dueDate', utcStartOfDay(asOf)] },
                ],
              },
              then: 'overdue',
            },
            { case: { $gt: [{ $ifNull: ['$paidAmount', 0] }, 0] }, then: 'partial' },
          ],
          default: 'pending',
        },
      },
    },
  },
];

const getExpenses = async (query = {}, asOf = new Date()) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  const filter = {
    ...getDateFilter(query),
    ...(query.status === 'all' ? {} : { status: query.status || 'active' }),
  };
  if (query.category) filter.category = query.category;
  if (query.paymentMethod) filter.paymentMethod = query.paymentMethod;
  if (query.search && query.search.trim()) {
    const search = new RegExp(escapeRegex(query.search.trim()), 'i');
    filter.$or = [
      { title: search },
      { payee: search },
      { notes: search },
      { description: search },
      { category: search },
      { transactionReference: search },
    ];
  }

  const sortFields = new Set(['date', 'dueDate', 'title', 'category', 'payee', 'amount', 'paidAmount', 'createdAt']);
  const sortBy = sortFields.has(query.sortBy) ? query.sortBy : 'date';
  const sortOrder = query.sortOrder === 'asc' ? 1 : -1;
  const pipeline = [
    { $match: filter },
    ...buildPaymentStatusStages(asOf),
    ...(query.paymentStatus
      ? [{ $match: { effectivePaymentStatus: query.paymentStatus } }]
      : []),
    { $sort: { [sortBy]: sortOrder, _id: -1 } },
    {
      $facet: {
        data: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        count: [{ $count: 'total' }],
      },
    },
  ];
  const [result = { data: [], count: [] }] = await Expense.aggregate(pipeline);
  const data = (result.data || []).map((expense) => serializeExpense(expense, asOf));
  const total = result.count?.[0]?.total || 0;

  return {
    data,
    pagination: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
  };
};

const getExpenseById = async (id) => {
  const expense = await Expense.findById(id).lean();
  if (!expense) throw serviceError('Expense not found', 404);
  const payments = await ExpensePayment.find({ expenseId: expense._id }).sort({ date: 1, createdAt: 1 }).lean();
  return { ...serializeExpense(expense), payments };
};

const createExpense = async (data, actorId = null) => {
  await getActiveExpenseCategory(data.category);
  const normalized = normalizeExpense(data);
  if (normalized.paidAmount > normalized.amount) {
    throw serviceError('Paid amount cannot exceed the expense amount', 400);
  }

  const session = await mongoose.startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      const [expense] = await Expense.create(
        [
          {
            ...normalized,
            recurringExpenseId: data.recurringExpenseId || null,
            recurringOccurrenceId: data.recurringOccurrenceId || undefined,
            auditTrail: [
              {
                action: data.recurringExpenseId ? 'recurring_generated' : 'created',
                actorId,
                details: { amount: normalized.amount, category: normalized.category },
              },
            ],
          },
        ],
        { session }
      );
      created = expense;

      if (normalized.paidAmount > 0) {
        const idempotencyKey = data.initialPaymentKey || crypto.randomUUID();
        await ExpensePayment.create(
          [
            {
              expenseId: expense._id,
              idempotencyKey,
              amount: normalized.paidAmount,
              date: normalized.date || new Date(),
              paymentMethod: normalized.paymentMethod,
              reference: normalized.transactionReference,
              source: data.recurringExpenseId ? 'recurring' : 'initial',
              actorId,
            },
          ],
          { session }
        );
      }
    });
  } finally {
    await session.endSession();
  }
  return serializeExpense(created.toObject());
};

const updateExpense = async (id, data, actorId = null) => {
  const expense = await Expense.findById(id);
  if (!expense) throw serviceError('Expense not found', 404);
  if (expense.status !== 'active') throw serviceError('Cancelled expenses cannot be edited', 409);
  if (data.category !== expense.category) await getActiveExpenseCategory(data.category);

  const normalized = normalizeExpense({ ...data, paidAmount: expense.paidAmount || 0 });
  if (normalized.amount < round(expense.paidAmount || 0, 2)) {
    throw serviceError('Expense amount cannot be less than the amount already paid', 400);
  }

  const changed = {};
  for (const key of [
    'title',
    'date',
    'dueDate',
    'category',
    'amount',
    'payee',
    'paymentMethod',
    'notes',
    'description',
    'transactionReference',
    'receipt',
  ]) {
    if (data[key] !== undefined) {
      changed[key] = { from: expense[key] ?? null, to: normalized[key] ?? null };
      expense[key] = normalized[key];
    }
  }
  expense.paidAmount = round(expense.paidAmount || 0, 2);
  const balance = getExpensePaymentState(expense);
  expense.remainingAmount = balance.remainingAmount;
  expense.paymentStatus = balance.paymentStatus === 'overdue' ? 'pending' : balance.paymentStatus;
  expense.auditTrail.push({ action: 'updated', actorId, details: changed });
  await expense.save();
  return serializeExpense(expense.toObject());
};

const cancelExpense = async (id, actorId = null) => {
  const expense = await Expense.findById(id);
  if (!expense) throw serviceError('Expense not found', 404);
  if (expense.status !== 'active') throw serviceError('Expense is already cancelled', 409);
  expense.status = 'cancelled';
  expense.cancelledAt = new Date();
  expense.auditTrail.push({
    action: 'cancelled',
    actorId,
    details: { paidAmount: round(expense.paidAmount || 0, 2), amount: round(expense.amount, 2) },
  });
  await expense.save();
  return serializeExpense(expense.toObject());
};

const comparePaymentRequest = (existing, data) =>
  round(existing.amount, 2) === round(data.amount, 2) &&
  existing.paymentMethod === data.paymentMethod &&
  (existing.reference || '') === (data.reference || '') &&
  (existing.notes || '') === (data.notes || '') &&
  (!data.date || parseDate(existing.date).getTime() === parseDate(data.date).getTime());

const recordExpensePayment = async (id, data, actorId = null) => {
  const session = await mongoose.startSession();
  let payment;
  try {
    await session.withTransaction(async () => {
      const existing = await ExpensePayment.findOne({
        expenseId: id,
        idempotencyKey: data.idempotencyKey,
      }).session(session);
      if (existing) {
        if (!comparePaymentRequest(existing, data)) {
          throw serviceError('This payment request key has already been used for different payment details', 409);
        }
        payment = existing;
        return;
      }

      const expense = await Expense.findById(id).session(session);
      if (!expense) throw serviceError('Expense not found', 404);
      if (expense.status !== 'active') throw serviceError('Cancelled expenses cannot receive payments', 409);
      const amount = round(data.amount, 2);
      if (amount <= 0) throw serviceError('Payment amount must be greater than zero', 400);

      const currentPaid = round(expense.paidAmount || 0, 2);
      const totalAmount = round(expense.amount, 2);
      if (round(currentPaid + amount, 2) > totalAmount) {
        throw serviceError('Payment cannot exceed the remaining expense balance', 400);
      }

      const [createdPayment] = await ExpensePayment.create(
        [
          {
            expenseId: expense._id,
            idempotencyKey: data.idempotencyKey,
            amount,
            date: parseDate(data.date) || new Date(),
            paymentMethod: data.paymentMethod,
            reference: data.reference || '',
            notes: data.notes || '',
            source: 'manual',
            actorId,
          },
        ],
        { session }
      );
      payment = createdPayment;
      expense.paidAmount = round(currentPaid + amount, 2);
      expense.paymentMethod = data.paymentMethod;
      if (data.reference) expense.transactionReference = data.reference;
      const balance = getExpensePaymentState(expense, data.date ? parseDate(data.date) : new Date());
      expense.remainingAmount = balance.remainingAmount;
      expense.paymentStatus = balance.paymentStatus === 'overdue' ? 'pending' : balance.paymentStatus;
      expense.auditTrail.push({
        action: 'payment_recorded',
        actorId,
        details: { paymentId: createdPayment._id, amount, paidAmount: expense.paidAmount, remainingAmount: balance.remainingAmount },
      });
      await expense.save({ session });
    });
  } catch (error) {
    if (error.code === 11000) {
      const existing = await ExpensePayment.findOne({ expenseId: id, idempotencyKey: data.idempotencyKey }).lean();
      if (existing && comparePaymentRequest(existing, data)) return existing;
      if (existing) throw serviceError('This payment request key has already been used for different payment details', 409);
    }
    throw error;
  } finally {
    await session.endSession();
  }
  return payment?.toObject ? payment.toObject() : payment;
};

const getExpenseAnalytics = async (query = {}) => {
  const [result = {}] = await Expense.aggregate([
    { $match: { status: 'active', ...getDateFilter(query) } },
    {
      $facet: {
        totals: [{ $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } }],
        monthlyTrend: [
          { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date', timezone: 'UTC' } }, amount: { $sum: '$amount' } } },
          { $sort: { _id: 1 } },
        ],
        byCategory: [
          { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
          { $sort: { amount: -1, _id: 1 } },
        ],
        byPaymentMethod: [
          { $group: { _id: '$paymentMethod', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
          { $sort: { amount: -1, _id: 1 } },
        ],
      },
    },
  ]);
  const totals = result.totals?.[0] || { amount: 0, count: 0 };
  const roundRows = (rows = []) =>
    rows.map(({ _id, amount, count }) => ({ name: _id, amount: round(amount), count }));

  return {
    totalAmount: round(totals.amount),
    expenseCount: totals.count,
    monthlyTrend: (result.monthlyTrend || []).map(({ _id, amount }) => ({
      month: _id,
      amount: round(amount),
    })),
    byCategory: roundRows(result.byCategory),
    byPaymentMethod: roundRows(result.byPaymentMethod),
  };
};

module.exports = {
  paymentMethods,
  getDateFilter,
  normalizeExpense,
  serializeExpense,
  getExpensePaymentState,
  buildPaymentStatusStages,
  createExpense,
  getExpenses,
  getExpenseById,
  updateExpense,
  cancelExpense,
  recordExpensePayment,
  getExpenseAnalytics,
};
