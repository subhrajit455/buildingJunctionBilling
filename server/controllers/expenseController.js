const {
  expenseInputSchema,
  expenseUpdateSchema,
  paymentInputSchema,
} = require('../validators/expenseValidator');
const expenseService = require('../services/expenseService');
const {
  getExpenseOverview: loadExpenseOverview,
  getExpenseReport: loadExpenseReport,
} = require('../services/expenseAnalyticsService');
const { uploadToVaisBucket } = require('../services/vaisBucketService');

const isValidDateOnly = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const validateDateRange = (query) => {
  for (const key of ['from', 'to']) {
    if (query[key] && !isValidDateOnly(query[key])) return `Invalid ${key} date`;
  }
  if (query.from && query.to && query.from > query.to) {
    return 'Start date must be on or before end date';
  }
  return null;
};

const validate = (schema, input, res) => {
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

const statusFor = (error) =>
  error.statusCode || (error.name === 'CastError' || error.name === 'ValidationError' ? 400 : 500);

const createExpense = async (req, res, next) => {
  try {
    const data = validate(expenseInputSchema, req.body, res);
    if (!data) return;
    const expense = await expenseService.createExpense(data, req.user?._id || req.user?.id || null);
    return res.status(201).json({ success: true, data: expense });
  } catch (error) {
    if (error.statusCode) return res.status(statusFor(error)).json({ success: false, message: error.message });
    return next(error);
  }
};

const getExpenses = async (req, res, next) => {
  try {
    const dateError = validateDateRange(req.query);
    if (dateError) return res.status(400).json({ success: false, message: dateError });
    const result = await expenseService.getExpenses(req.query);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
};

const getExpenseAnalytics = async (req, res, next) => {
  try {
    const dateError = validateDateRange(req.query);
    if (dateError) return res.status(400).json({ success: false, message: dateError });
    const data = await expenseService.getExpenseAnalytics(req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

const getExpenseOverview = async (req, res, next) => {
  try {
    const data = await loadExpenseOverview(req.query.range || '12m');
    return res.status(200).json({ success: true, data });
  } catch (error) {
    if (error.statusCode) return res.status(statusFor(error)).json({ success: false, message: error.message });
    return next(error);
  }
};

const getExpenseReport = async (req, res, next) => {
  try {
    const dateError = validateDateRange(req.query);
    if (dateError) return res.status(400).json({ success: false, message: dateError });
    if (req.query.paymentStatus && !['paid', 'pending', 'partial', 'overdue'].includes(req.query.paymentStatus)) {
      return res.status(400).json({ success: false, message: 'Invalid payment status filter' });
    }
    const data = await loadExpenseReport(req.query);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    if (error.statusCode) return res.status(statusFor(error)).json({ success: false, message: error.message });
    return next(error);
  }
};

const getExpenseById = async (req, res, next) => {
  try {
    const data = await expenseService.getExpenseById(req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    if (error.statusCode) return res.status(statusFor(error)).json({ success: false, message: error.message });
    return next(error);
  }
};

const updateExpense = async (req, res, next) => {
  try {
    const data = validate(expenseUpdateSchema, req.body, res);
    if (!data) return;
    const updated = await expenseService.updateExpense(
      req.params.id,
      data,
      req.user?._id || req.user?.id || null
    );
    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    if (error.statusCode) return res.status(statusFor(error)).json({ success: false, message: error.message });
    return next(error);
  }
};

const cancelExpense = async (req, res, next) => {
  try {
    const data = await expenseService.cancelExpense(
      req.params.id,
      req.user?._id || req.user?.id || null
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    if (error.statusCode) return res.status(statusFor(error)).json({ success: false, message: error.message });
    return next(error);
  }
};

const recordExpensePayment = async (req, res, next) => {
  try {
    const data = validate(paymentInputSchema, req.body, res);
    if (!data) return;
    const payment = await expenseService.recordExpensePayment(
      req.params.id,
      data,
      req.user?._id || req.user?.id || null
    );
    return res.status(201).json({ success: true, data: payment });
  } catch (error) {
    if (error.statusCode) return res.status(statusFor(error)).json({ success: false, message: error.message });
    return next(error);
  }
};

const uploadReceipt = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No receipt file uploaded' });
    }
    const uploaded = await uploadToVaisBucket({
      buffer: req.file.buffer,
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      visibility: 'public',
    });
    if (!uploaded?.fileUrl) throw new Error('Receipt storage did not return a file URL.');
    return res.status(201).json({
      success: true,
      data: {
        fileId: uploaded.fileId || '',
        fileName: uploaded.fileName || req.file.originalname,
        fileUrl: uploaded.fileUrl,
        fileType: uploaded.fileType || (req.file.mimetype.startsWith('image/') ? 'image' : 'document'),
        mimeType: uploaded.mimeType || req.file.mimetype,
        size: uploaded.size || req.file.size,
        uploadedAt: uploaded.uploadedAt || new Date(),
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  validateDateRange,
  createExpense,
  getExpenses,
  getExpenseAnalytics,
  getExpenseOverview,
  getExpenseReport,
  getExpenseById,
  updateExpense,
  cancelExpense,
  recordExpensePayment,
  uploadReceipt,
};
