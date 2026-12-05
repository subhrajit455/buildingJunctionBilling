import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import Expense from '../models/Expense';
import ExpenseCategory from '../models/ExpenseCategory';
import ExpensePayment from '../models/ExpensePayment';
import RecurringExpense from '../models/RecurringExpense';
import {
  cancelExpense,
  createExpense,
  getExpenseAnalytics,
  getExpenseById,
  getExpenses,
  recordExpensePayment,
  updateExpense,
} from '../services/expenseService';
import {
  getExpenseCategories,
  setExpenseCategoryStatus,
  updateExpenseCategory,
} from '../services/expenseCategoryService';
import { getExpenseOverview, getExpenseReport } from '../services/expenseAnalyticsService';
import {
  advanceRecurringDate,
  createRecurringExpense,
  generateDueRecurringExpenses,
  setRecurringExpenseStatus,
} from '../services/recurringExpenseService';
import { expenseInputSchema } from '../validators/expenseValidator';

const TEST_DB_URI =
  process.env.MONGODB_TEST_URI ||
  'mongodb://127.0.0.1:27017/construction_expenses_test_db?replicaSet=rs0';

describe('Expense records and analytics', () => {
  beforeAll(async () => {
    await mongoose.connect(TEST_DB_URI);
    await Promise.all([
      Expense.createCollection(),
      ExpenseCategory.createCollection(),
      ExpensePayment.createCollection(),
      RecurringExpense.createCollection(),
    ]);
    await Promise.all([
      Expense.init(),
      ExpenseCategory.init(),
      ExpensePayment.init(),
      RecurringExpense.init(),
    ]);
  }, 30000);

  afterAll(async () => {
    if (mongoose.connection.db) await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }, 30000);

  beforeEach(async () => {
    await Promise.all([
      Expense.deleteMany({}),
      ExpensePayment.deleteMany({}),
      RecurringExpense.deleteMany({}),
    ]);
  });

  it('rounds each expense to cents and aggregates only the selected date range', async () => {
    await createExpense({
      date: '2026-03-15',
      category: 'Labour',
      amount: 123.456,
      paymentMethod: 'UPI',
    });
    await createExpense({
      date: '2026-03-28',
      category: 'Labour',
      amount: 0.105,
      paymentMethod: 'Cash',
    });
    await createExpense({
      date: '2026-04-02',
      category: 'Materials',
      amount: 200,
      paymentMethod: 'Card',
    });

    const analytics = await getExpenseAnalytics({ from: '2026-03-01', to: '2026-03-31' });

    expect(analytics.totalAmount).toBe(123.57);
    expect(analytics.expenseCount).toBe(2);
    expect(analytics.monthlyTrend).toEqual([{ month: '2026-03', amount: 123.57 }]);
    expect(analytics.byCategory).toEqual([{ name: 'Labour', amount: 123.57, count: 2 }]);
    expect(analytics.byPaymentMethod).toEqual([
      { name: 'UPI', amount: 123.46, count: 1 },
      { name: 'Cash', amount: 0.11, count: 1 },
    ]);
  });

  it('retains cancelled records while excluding them from active analytics', async () => {
    const expense = await createExpense({
      date: '2026-05-10',
      category: 'Transport',
      amount: 500,
      paymentMethod: 'Cash',
    });
    await cancelExpense(expense._id);

    expect((await getExpenseAnalytics({ from: '2026-05-01', to: '2026-05-31' })).totalAmount).toBe(0);
    expect((await getExpenses({ status: 'active' })).data).toHaveLength(0);
    expect((await getExpenses({ status: 'all' })).data[0].status).toBe('cancelled');
  });

  it('rejects positive amounts that round below one paisa', () => {
    const result = expenseInputSchema.safeParse({
      date: '2026-05-10',
      category: 'Transport',
      amount: 0.004,
      paymentMethod: 'Cash',
    });

    expect(result.success).toBe(false);
  });

  it('records initial payments separately and calculates the remaining balance', async () => {
    const expense = await createExpense({
      date: '2026-12-05',
      title: 'Monthly software plan',
      category: 'Software & Subscriptions',
      amount: 100.005,
      paidAmount: 25.005,
      paymentMethod: 'UPI',
      transactionReference: 'TX-001',
    });

    expect(expense).toMatchObject({
      amount: 100.01,
      paidAmount: 25.01,
      remainingAmount: 75,
      paymentStatus: 'partial',
    });
    const detail = await getExpenseById(expense._id);
    expect(detail.payments).toHaveLength(1);
    expect(detail.payments[0]).toMatchObject({ amount: 25.01, paymentMethod: 'UPI', reference: 'TX-001' });
  });

  it('makes payment retries idempotent and never counts a payment as a second expense', async () => {
    const expense = await createExpense({
      date: '2026-12-01',
      category: 'Office Supplies',
      amount: 100,
      paymentMethod: 'Cash',
    });
    const firstRequest = {
      idempotencyKey: 'expense-payment-one',
      amount: 40,
      date: '2026-12-02',
      paymentMethod: 'UPI',
      reference: 'UPI-1',
    };

    const first = await recordExpensePayment(expense._id, firstRequest);
    const retry = await recordExpensePayment(expense._id, firstRequest);
    expect(String(retry._id)).toBe(String(first._id));
    expect((await getExpenseById(expense._id)).payments).toHaveLength(1);
    expect(await getExpenseById(expense._id)).toMatchObject({
      paidAmount: 40,
      remainingAmount: 60,
      paymentStatus: 'partial',
    });

    await recordExpensePayment(expense._id, {
      idempotencyKey: 'expense-payment-two',
      amount: 60,
      date: '2026-12-03',
      paymentMethod: 'Bank Transfer',
    });
    const detail = await getExpenseById(expense._id);
    expect(detail).toMatchObject({ paidAmount: 100, remainingAmount: 0, paymentStatus: 'paid' });
    expect(detail.payments).toHaveLength(2);
    expect((await getExpenseAnalytics()).totalAmount).toBe(100);
    expect((await getExpenseAnalytics()).expenseCount).toBe(1);
  });

  it('rejects payment overages, amount edits below paid value, and conflicting idempotency reuse', async () => {
    const expense = await createExpense({
      date: '2026-12-01',
      category: 'Electricity',
      amount: 100,
      paymentMethod: 'Cash',
    });
    const request = {
      idempotencyKey: 'expense-payment-three',
      amount: 30,
      paymentMethod: 'Cash',
    };
    await recordExpensePayment(expense._id, request);

    await expect(
      recordExpensePayment(expense._id, { ...request, amount: 31 })
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      recordExpensePayment(expense._id, {
        idempotencyKey: 'expense-payment-four',
        amount: 71,
        paymentMethod: 'Cash',
      })
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      updateExpense(expense._id, {
        date: '2026-12-01',
        category: 'Electricity',
        amount: 29,
        paymentMethod: 'Cash',
      })
    ).rejects.toMatchObject({ statusCode: 400 });
    expect((await getExpenseById(expense._id)).paidAmount).toBe(30);
  });

  it('treats legacy expenses without payment fields as pending and exposes overdue filters', async () => {
    await Expense.collection.insertOne({
      date: new Date('2026-12-01T00:00:00.000Z'),
      dueDate: new Date('2026-12-02T00:00:00.000Z'),
      category: 'Rent',
      amount: 75,
      paymentMethod: 'Cash',
      status: 'active',
    });

    const [all, overdue] = await Promise.all([
      getExpenses({ status: 'active' }, new Date('2026-12-05T12:00:00.000Z')),
      getExpenses({ status: 'active', paymentStatus: 'overdue' }, new Date('2026-12-05T12:00:00.000Z')),
    ]);
    expect(all.data[0]).toMatchObject({
      paidAmount: 0,
      remainingAmount: 75,
      paymentStatus: 'overdue',
    });
    expect(overdue.data).toHaveLength(1);
  });

  it('seeds suggested categories, preserves legacy references, and renames references safely', async () => {
    const existing = await createExpense({
      date: '2026-12-01',
      category: 'Office',
      amount: 55,
      paymentMethod: 'Cash',
    });
    const categories = await getExpenseCategories({ status: 'all' });
    expect(categories.data.some((category) => category.name === 'Office Rent')).toBe(true);
    expect(categories.data.some((category) => category.name === 'Office')).toBe(true);

    const category = await ExpenseCategory.findOne({ name: 'Office' });
    const renamed = await updateExpenseCategory(category._id, { name: 'Workspace' });
    expect(renamed.name).toBe('Workspace');
    expect((await getExpenseById(existing._id)).category).toBe('Workspace');
    await setExpenseCategoryStatus(category._id, false);
    await updateExpense(existing._id, {
      date: '2026-12-01',
      category: 'Workspace',
      amount: 60,
      paymentMethod: 'Cash',
    });
    await expect(createExpense({
      date: '2026-12-02',
      category: 'Workspace',
      amount: 20,
      paymentMethod: 'Cash',
    })).rejects.toMatchObject({ statusCode: 400 });
    expect((await Expense.findById(existing._id)).category).toBe('Workspace');
  });

  it('returns reconciled overview KPIs, selected-range charts, and filtered report totals', async () => {
    const now = new Date('2026-06-10T12:00:00.000Z');
    await createExpense({
      date: '2026-06-05',
      category: 'Software & Subscriptions',
      amount: 100,
      paidAmount: 100,
      paymentMethod: 'Bank Transfer',
    });
    await createExpense({
      date: '2026-06-08',
      dueDate: '2026-06-30',
      category: 'Office Rent',
      amount: 200,
      paidAmount: 50,
      paymentMethod: 'UPI',
    });
    await createExpense({
      date: '2026-05-15',
      dueDate: '2026-05-20',
      category: 'Travel',
      amount: 300,
      paymentMethod: 'Cash',
    });

    const overview = await getExpenseOverview('7d', now);
    expect(overview.kpis).toEqual({
      totalExpenses: 600,
      currentMonthExpenses: 300,
      paidExpenses: 150,
      pendingExpenses: 150,
      overdueExpenses: 300,
      averageMonthlyExpenses: 50,
      expenseCount: 3,
    });
    expect(overview.monthlyTrend).toHaveLength(7);
    expect(overview.monthlyTrend.reduce((sum, item) => sum + item.amount, 0)).toBe(300);
    expect(overview.paymentStatusDistribution).toEqual([
      { name: 'paid', amount: 100, count: 1 },
      { name: 'partial', amount: 200, count: 1 },
    ]);

    const report = await getExpenseReport({ from: '2026-06-01', to: '2026-06-30' }, now);
    expect(report.summary).toEqual({ totalAmount: 300, paidAmount: 150, remainingAmount: 150, expenseCount: 2 });
    expect(report.previousPeriod).toMatchObject({ totalAmount: 300, changeAmount: 0, changePercent: 0 });
    const partialReport = await getExpenseReport(
      { from: '2026-06-01', to: '2026-06-30', paymentStatus: 'partial' },
      now
    );
    expect(partialReport.summary).toEqual({
      totalAmount: 200,
      paidAmount: 50,
      remainingAmount: 150,
      expenseCount: 1,
    });
    expect(partialReport.records).toHaveLength(1);
  });

  it('catches up each due monthly occurrence once and preserves month-end anchoring', async () => {
    const schedule = await createRecurringExpense({
      title: 'Monthly office rent',
      category: 'Office Rent',
      amount: 1250,
      frequency: 'monthly',
      startDate: '2026-01-31',
      endDate: '2026-03-31',
      nextDueDate: '2026-01-31',
      paymentMethod: 'Bank Transfer',
    });

    const firstRun = await generateDueRecurringExpenses(new Date('2026-03-31T12:00:00.000Z'));
    const secondRun = await generateDueRecurringExpenses(new Date('2026-03-31T12:00:00.000Z'));
    const generated = await Expense.find({ recurringExpenseId: schedule._id }).sort({ date: 1 }).lean();

    expect(firstRun.generated).toBe(3);
    expect(secondRun.generated).toBe(0);
    expect(generated.map((expense) => expense.date.toISOString().slice(0, 10))).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
    expect(generated.map((expense) => expense.recurringOccurrenceId)).toHaveLength(3);
    expect(advanceRecurringDate(new Date('2026-02-28T00:00:00.000Z'), 'monthly', 31).toISOString().slice(0, 10))
      .toBe('2026-03-31');
  });

  it('does not generate while paused and skips missed periods on resume', async () => {
    const schedule = await createRecurringExpense({
      title: 'Weekly cleaning service',
      category: 'Office Rent',
      amount: 80,
      frequency: 'weekly',
      startDate: '2026-01-01',
      nextDueDate: '2026-01-01',
      paymentMethod: 'Cash',
    });
    await setRecurringExpenseStatus(schedule._id, 'paused', null, new Date('2026-01-10T12:00:00.000Z'));
    const pausedRun = await generateDueRecurringExpenses(new Date('2026-01-10T12:00:00.000Z'));
    expect(pausedRun.generated).toBe(0);
    expect(await Expense.countDocuments({ recurringExpenseId: schedule._id })).toBe(0);

    const resumed = await setRecurringExpenseStatus(schedule._id, 'active', null, new Date('2026-01-10T12:00:00.000Z'));
    expect(resumed.nextDueDate.toISOString().slice(0, 10)).toBe('2026-01-15');
    const resumedRun = await generateDueRecurringExpenses(new Date('2026-01-10T12:00:00.000Z'));
    expect(resumedRun.generated).toBe(0);
    expect(await Expense.countDocuments({ recurringExpenseId: schedule._id })).toBe(0);
  });

  it('allows only one occurrence when duplicate scheduler runs overlap', async () => {
    const schedule = await createRecurringExpense({
      title: 'Scheduled software subscription',
      category: 'Software & Subscriptions',
      amount: 45,
      frequency: 'monthly',
      startDate: '2026-05-01',
      nextDueDate: '2026-05-01',
      paymentMethod: 'Credit Card',
    });
    const now = new Date('2026-05-01T12:00:00.000Z');

    await Promise.all([
      generateDueRecurringExpenses(now),
      generateDueRecurringExpenses(now),
    ]);

    expect(await Expense.countDocuments({ recurringExpenseId: schedule._id })).toBe(1);
    expect(await Expense.countDocuments({ recurringOccurrenceId: `${schedule._id}:2026-05-01` })).toBe(1);
  });
});
