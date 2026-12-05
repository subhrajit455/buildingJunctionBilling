const {
  recurringExpenseInputSchema,
  recurringExpenseUpdateSchema,
  recurringStatusSchema,
} = require('../validators/expenseValidator');
const recurringService = require('../services/recurringExpenseService');

const parse = (schema, input, res) => {
  const result = schema.safeParse(input);
  if (!result.success) {
    res.status(400).json({
      success: false,
      message: result.error.issues[0]?.message || 'Validation error',
      errors: result.error.issues,
    });
    return null;
  }
  return result.data;
};

const handleError = (error, res, next) => {
  if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
  if (error.name === 'CastError' || error.name === 'ValidationError') {
    return res.status(400).json({ success: false, message: error.message });
  }
  return next(error);
};

const getRecurringExpenses = async (req, res, next) => {
  try {
    const data = await recurringService.getRecurringExpenses(req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return handleError(error, res, next);
  }
};

const createRecurringExpense = async (req, res, next) => {
  const data = parse(recurringExpenseInputSchema, req.body, res);
  if (!data) return;
  try {
    const schedule = await recurringService.createRecurringExpense(
      data,
      req.user?._id || req.user?.id || null
    );
    return res.status(201).json({ success: true, data: schedule });
  } catch (error) {
    return handleError(error, res, next);
  }
};

const updateRecurringExpense = async (req, res, next) => {
  const data = parse(recurringExpenseUpdateSchema, req.body, res);
  if (!data) return;
  try {
    const schedule = await recurringService.updateRecurringExpense(
      req.params.id,
      data,
      req.user?._id || req.user?.id || null
    );
    return res.status(200).json({ success: true, data: schedule });
  } catch (error) {
    return handleError(error, res, next);
  }
};

const setRecurringExpenseStatus = async (req, res, next) => {
  const data = parse(recurringStatusSchema, req.body, res);
  if (!data) return;
  try {
    const schedule = await recurringService.setRecurringExpenseStatus(
      req.params.id,
      data.status,
      req.user?._id || req.user?.id || null
    );
    return res.status(200).json({ success: true, data: schedule });
  } catch (error) {
    return handleError(error, res, next);
  }
};

module.exports = {
  getRecurringExpenses,
  createRecurringExpense,
  updateRecurringExpense,
  setRecurringExpenseStatus,
};
