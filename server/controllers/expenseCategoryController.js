const {
  expenseCategoryInputSchema,
} = require('../validators/expenseValidator');
const categoryService = require('../services/expenseCategoryService');

const sendValidationError = (schema, input, res) => {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || 'Validation error',
      errors: parsed.error.issues,
    });
    return null;
  }
  return parsed.data;
};

const handleError = (error, res, next) => {
  if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
  return next(error);
};

const getExpenseCategories = async (req, res, next) => {
  try {
    const result = await categoryService.getExpenseCategories(req.query);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return handleError(error, res, next);
  }
};

const createExpenseCategory = async (req, res, next) => {
  const data = sendValidationError(expenseCategoryInputSchema, req.body, res);
  if (!data) return;
  try {
    const category = await categoryService.createExpenseCategory(data);
    return res.status(201).json({ success: true, data: category });
  } catch (error) {
    return handleError(error, res, next);
  }
};

const updateExpenseCategory = async (req, res, next) => {
  const data = sendValidationError(expenseCategoryInputSchema.partial(), req.body, res);
  if (!data) return;
  try {
    const category = await categoryService.updateExpenseCategory(req.params.id, data);
    return res.status(200).json({ success: true, data: category });
  } catch (error) {
    return handleError(error, res, next);
  }
};

const setExpenseCategoryStatus = async (req, res, next) => {
  if (typeof req.body.isActive !== 'boolean') {
    return res.status(400).json({ success: false, message: 'isActive must be a boolean' });
  }
  try {
    const category = await categoryService.setExpenseCategoryStatus(req.params.id, req.body.isActive);
    return res.status(200).json({ success: true, data: category });
  } catch (error) {
    return handleError(error, res, next);
  }
};

module.exports = {
  getExpenseCategories,
  createExpenseCategory,
  updateExpenseCategory,
  setExpenseCategoryStatus,
};
