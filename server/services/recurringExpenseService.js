const mongoose = require('mongoose');
const Expense = require('../models/Expense');
const RecurringExpense = require('../models/RecurringExpense');
const { round } = require('../utils/money');
const { getActiveExpenseCategory } = require('./expenseCategoryService');

const serviceError = (message, statusCode) => Object.assign(new Error(message), { statusCode });
const monthSteps = { monthly: 1, quarterly: 3, yearly: 12 };

const parseDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00.000Z`);
  return new Date(value);
};

const occurrenceKey = (recurringId, date) =>
  `${recurringId}:${new Date(date).toISOString().slice(0, 10)}`;

const advanceRecurringDate = (date, frequency, anchorDay = new Date(date).getUTCDate()) => {
  const next = new Date(date);
  if (frequency === 'daily') next.setUTCDate(next.getUTCDate() + 1);
  else if (frequency === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else {
    const targetMonth = next.getUTCMonth() + monthSteps[frequency];
    const firstOfTargetMonth = new Date(Date.UTC(next.getUTCFullYear(), targetMonth, 1));
    const daysInTargetMonth = new Date(Date.UTC(
      firstOfTargetMonth.getUTCFullYear(),
      firstOfTargetMonth.getUTCMonth() + 1,
      0
    )).getUTCDate();
    firstOfTargetMonth.setUTCDate(Math.min(anchorDay, daysInTargetMonth));
    return firstOfTargetMonth;
  }
  return next;
};

const getRecurringExpenses = async ({ status = 'all', search = '' } = {}) => {
  const filter = {};
  if (['active', 'paused', 'completed'].includes(status)) filter.status = status;
  if (search.trim()) {
    const escaped = search.trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    filter.$or = [{ title: new RegExp(escaped, 'i') }, { category: new RegExp(escaped, 'i') }, { payee: new RegExp(escaped, 'i') }];
  }
  const schedules = await RecurringExpense.find(filter).sort({ nextDueDate: 1 }).lean();
  return Promise.all(
    schedules.map(async (schedule) => ({
      ...schedule,
      amount: round(schedule.amount, 2),
      generatedCount: await Expense.countDocuments({ recurringExpenseId: schedule._id }),
      recentHistory: await Expense.find({ recurringExpenseId: schedule._id })
        .sort({ date: -1 })
        .limit(5)
        .select('title date amount paymentStatus status')
        .lean(),
    }))
  );
};

const createRecurringExpense = async (data, actorId = null) => {
  await getActiveExpenseCategory(data.category);
  const startDate = parseDate(data.startDate);
  const endDate = parseDate(data.endDate);
  if (endDate && endDate < startDate) throw serviceError('End date must be on or after start date', 400);
  const nextDueDate = parseDate(data.nextDueDate) || startDate;
  if (nextDueDate < startDate) throw serviceError('Next due date cannot be before start date', 400);

  const schedule = await RecurringExpense.create({
    ...data,
    amount: round(data.amount, 2),
    startDate,
    endDate,
    nextDueDate,
    anchorDay: startDate.getUTCDate(),
    auditTrail: [{ action: 'created', actorId, details: { amount: round(data.amount, 2), frequency: data.frequency } }],
  });
  if (endDate && nextDueDate > endDate) {
    schedule.status = 'completed';
    schedule.auditTrail.push({ action: 'completed', actorId, details: { reason: 'schedule_after_end_date' } });
    await schedule.save();
  }
  return schedule;
};

const updateRecurringExpense = async (id, data, actorId = null) => {
  const schedule = await RecurringExpense.findById(id);
  if (!schedule) throw serviceError('Recurring expense not found', 404);
  if (schedule.status === 'completed') throw serviceError('Completed schedules cannot be edited', 409);

  const nextCategory = data.category === undefined ? schedule.category : data.category;
  if (data.category !== undefined && nextCategory !== schedule.category) {
    await getActiveExpenseCategory(nextCategory);
  }
  const oldValues = {};
  for (const key of [
    'title',
    'category',
    'amount',
    'frequency',
    'startDate',
    'endDate',
    'nextDueDate',
    'payee',
    'paymentMethod',
    'reminderDaysBefore',
    'description',
  ]) {
    if (data[key] === undefined) continue;
    oldValues[key] = schedule[key];
    schedule[key] = ['startDate', 'endDate', 'nextDueDate'].includes(key)
      ? parseDate(data[key])
      : key === 'amount'
        ? round(data[key], 2)
        : data[key];
  }
  if (data.startDate !== undefined && data.nextDueDate === undefined) {
    schedule.nextDueDate = parseDate(data.startDate);
  }
  if (data.startDate !== undefined) schedule.anchorDay = schedule.startDate.getUTCDate();
  if (schedule.endDate && schedule.endDate < schedule.startDate) {
    throw serviceError('End date must be on or after start date', 400);
  }
  if (schedule.nextDueDate < schedule.startDate) {
    throw serviceError('Next due date cannot be before start date', 400);
  }
  schedule.auditTrail.push({ action: 'updated', actorId, details: { before: oldValues } });
  if (schedule.endDate && schedule.nextDueDate > schedule.endDate) {
    schedule.status = 'completed';
    schedule.auditTrail.push({ action: 'completed', actorId, details: { reason: 'schedule_after_end_date' } });
  }
  await schedule.save();
  return schedule;
};

const setRecurringExpenseStatus = async (id, status, actorId = null, now = new Date()) => {
  const schedule = await RecurringExpense.findById(id);
  if (!schedule) throw serviceError('Recurring expense not found', 404);
  if (schedule.status === 'completed') throw serviceError('Completed schedules cannot be resumed or paused', 409);
  if (!['active', 'paused'].includes(status)) throw serviceError('Status must be active or paused', 400);

  if (schedule.status === status) return schedule;
  if (status === 'active') {
    const today = new Date(now);
    today.setUTCHours(0, 0, 0, 0);
    let nextDueDate = schedule.nextDueDate;
    while (nextDueDate < today) {
      nextDueDate = advanceRecurringDate(nextDueDate, schedule.frequency, schedule.anchorDay);
    }
    schedule.nextDueDate = nextDueDate;
  }
  schedule.status = status;
  schedule.auditTrail.push({
    action: status === 'paused' ? 'paused' : 'resumed',
    actorId,
    details: { nextDueDate: schedule.nextDueDate },
  });
  await schedule.save();
  return schedule;
};

const createNextOccurrence = async (scheduleId, now = new Date()) => {
  const session = await mongoose.startSession();
  let created = false;
  try {
    await session.withTransaction(async () => {
      const schedule = await RecurringExpense.findOne({
        _id: scheduleId,
        status: 'active',
        nextDueDate: { $lte: now },
      }).session(session);
      if (!schedule) return;

      const occurrenceDate = schedule.nextDueDate;
      if (schedule.endDate && occurrenceDate > schedule.endDate) {
        schedule.status = 'completed';
        schedule.auditTrail.push({ action: 'completed', details: { reason: 'end_date_reached' } });
        await schedule.save({ session });
        return;
      }

      const key = occurrenceKey(schedule._id, occurrenceDate);
      const existing = await Expense.findOne({ recurringOccurrenceId: key }).session(session);
      const nextDueDate = advanceRecurringDate(occurrenceDate, schedule.frequency, schedule.anchorDay);
      schedule.nextDueDate = nextDueDate;
      if (schedule.endDate && nextDueDate > schedule.endDate) {
        schedule.status = 'completed';
        schedule.auditTrail.push({ action: 'completed', details: { reason: 'end_date_reached' } });
      }
      await schedule.save({ session });

      if (existing) return;
      const [expense] = await Expense.create(
        [
          {
            title: schedule.title,
            category: schedule.category,
            amount: round(schedule.amount, 2),
            date: occurrenceDate,
            dueDate: occurrenceDate,
            payee: schedule.payee,
            paymentMethod: schedule.paymentMethod,
            description: schedule.description,
            paidAmount: 0,
            remainingAmount: round(schedule.amount, 2),
            paymentStatus: 'pending',
            recurringExpenseId: schedule._id,
            recurringOccurrenceId: key,
            auditTrail: [
              {
                action: 'recurring_generated',
                details: { recurringExpenseId: schedule._id, occurrenceDate },
              },
            ],
          },
        ],
        { session }
      );
      created = Boolean(expense);
    });
  } finally {
    await session.endSession();
  }
  return created;
};

const generateDueRecurringExpenses = async (now = new Date(), maxOccurrences = 250) => {
  let generated = 0;
  let processed = 0;
  while (processed < maxOccurrences) {
    const schedule = await RecurringExpense.findOne({
      status: 'active',
      nextDueDate: { $lte: now },
    })
      .sort({ nextDueDate: 1, _id: 1 })
      .select('_id')
      .lean();
    if (!schedule) break;
    const created = await createNextOccurrence(schedule._id, now);
    if (created) generated += 1;
    processed += 1;
  }
  return { generated, processed };
};

module.exports = {
  advanceRecurringDate,
  occurrenceKey,
  getRecurringExpenses,
  createRecurringExpense,
  updateRecurringExpense,
  setRecurringExpenseStatus,
  createNextOccurrence,
  generateDueRecurringExpenses,
};
