const mongoose = require('mongoose');
const Expense = require('../models/Expense');
const ExpenseCategory = require('../models/ExpenseCategory');
const RecurringExpense = require('../models/RecurringExpense');
const { round } = require('../utils/money');

const suggestedCategories = [
  'Office Rent',
  'Employee Salary',
  'Electricity',
  'Internet & Telephone',
  'Transportation',
  'Marketing & Advertising',
  'Office Supplies',
  'Maintenance & Repairs',
  'Travel',
  'Software & Subscriptions',
  'Bank Charges',
  'Miscellaneous',
];

const legacyCategories = [
  'Materials',
  'Labour',
  'Transport',
  'Equipment',
  'Utilities',
  'Rent',
  'Repairs',
  'Office',
  'Other',
];

let seedPromise;

const normalizeName = (name) => String(name || '').trim().toLocaleLowerCase('en');
const serviceError = (message, statusCode) => Object.assign(new Error(message), { statusCode });

const ensureDefaultExpenseCategories = async () => {
  if (!seedPromise) {
    seedPromise = (async () => {
      const historicalNames = await Expense.distinct('category');
      const records = new Map();
      for (const name of [...suggestedCategories, ...legacyCategories, ...historicalNames]) {
        const cleaned = String(name || '').trim();
        if (!cleaned) continue;
        const normalizedName = normalizeName(cleaned);
        const isSuggested = suggestedCategories.includes(cleaned);
        if (!records.has(normalizedName)) records.set(normalizedName, { name: cleaned, normalizedName, isSuggested });
      }

      await Promise.all(
        [...records.values()].map(({ name, normalizedName, isSuggested }) =>
          ExpenseCategory.updateOne(
            { normalizedName },
            { $setOnInsert: { name, normalizedName, isSuggested, isActive: true } },
            { upsert: true }
          )
        )
      );
    })().catch((error) => {
      seedPromise = null;
      throw error;
    });
  }
  await seedPromise;
};

const getExpenseCategories = async ({ search = '', status = 'active', page = 1, limit = 100 } = {}) => {
  await ensureDefaultExpenseCategories();
  const filter = {};
  if (status === 'active') filter.isActive = true;
  else if (status === 'inactive') filter.isActive = false;
  if (search.trim()) filter.name = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

  const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
  const limitNumber = Math.max(1, Math.min(200, Number.parseInt(limit, 10) || 100));
  const [categories, total, spending] = await Promise.all([
    ExpenseCategory.find(filter)
      .sort({ isActive: -1, name: 1 })
      .skip((pageNumber - 1) * limitNumber)
      .limit(limitNumber)
      .lean(),
    ExpenseCategory.countDocuments(filter),
    Expense.aggregate([
      { $match: { status: 'active' } },
      { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
  ]);
  const byCategory = new Map(spending.map((entry) => [normalizeName(entry._id), entry]));

  return {
    data: categories.map((category) => {
      const totals = byCategory.get(category.normalizedName) || { amount: 0, count: 0 };
      return { ...category, totalSpending: round(totals.amount || 0, 2), expenseCount: totals.count || 0 };
    }),
    pagination: {
      total,
      page: pageNumber,
      limit: limitNumber,
      totalPages: Math.ceil(total / limitNumber) || 1,
    },
  };
};

const createExpenseCategory = async ({ name, description = '' }) => {
  const cleaned = String(name || '').trim();
  if (!cleaned) throw serviceError('Category name is required', 400);
  try {
    return await ExpenseCategory.create({
      name: cleaned,
      normalizedName: normalizeName(cleaned),
      description: String(description).trim(),
      isActive: true,
    });
  } catch (error) {
    if (error.code === 11000) throw serviceError('A category with this name already exists', 409);
    throw error;
  }
};

const updateExpenseCategory = async (id, { name, description } = {}) => {
  const category = await ExpenseCategory.findById(id);
  if (!category) throw serviceError('Expense category not found', 404);
  const newName = name === undefined ? category.name : String(name).trim();
  if (!newName) throw serviceError('Category name is required', 400);
  const newKey = normalizeName(newName);

  if (newKey !== category.normalizedName) {
    const duplicate = await ExpenseCategory.findOne({ normalizedName: newKey, _id: { $ne: category._id } }).lean();
    if (duplicate) throw serviceError('A category with this name already exists', 409);

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await Expense.updateMany({ category: category.name }, { $set: { category: newName } }, { session });
        await RecurringExpense.updateMany({ category: category.name }, { $set: { category: newName } }, { session });
        category.name = newName;
        category.normalizedName = newKey;
        if (description !== undefined) category.description = String(description).trim();
        await category.save({ session });
      });
    } catch (error) {
      if (error.code === 11000) throw serviceError('A category with this name already exists', 409);
      throw error;
    } finally {
      await session.endSession();
    }
    return category;
  }

  if (description !== undefined) category.description = String(description).trim();
  await category.save();
  return category;
};

const setExpenseCategoryStatus = async (id, isActive) => {
  const existing = await ExpenseCategory.findById(id);
  if (!existing) throw serviceError('Expense category not found', 404);
  if (!isActive) {
    const activeSchedules = await RecurringExpense.countDocuments({
      category: existing.name,
      status: 'active',
    });
    if (activeSchedules) {
      throw serviceError('Pause or update active recurring expenses before deactivating this category', 409);
    }
  }
  const category = await ExpenseCategory.findByIdAndUpdate(
    id,
    { $set: { isActive: Boolean(isActive) } },
    { new: true, runValidators: true }
  );
  if (!category) throw serviceError('Expense category not found', 404);
  return category;
};

const getActiveExpenseCategory = async (name) => {
  await ensureDefaultExpenseCategories();
  const category = await ExpenseCategory.findOne({
    normalizedName: normalizeName(name),
    isActive: true,
  }).lean();
  if (!category) throw serviceError('Select an active expense category', 400);
  return category;
};

module.exports = {
  ensureDefaultExpenseCategories,
  getExpenseCategories,
  createExpenseCategory,
  updateExpenseCategory,
  setExpenseCategoryStatus,
  getActiveExpenseCategory,
  normalizeName,
  suggestedCategories,
};
