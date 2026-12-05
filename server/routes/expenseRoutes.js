const express = require('express');
const multer = require('multer');
const {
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
} = require('../controllers/expenseController');

const router = express.Router();
const categoryRoutes = require('./expenseCategoryRoutes');
const recurringRoutes = require('./recurringExpenseRoutes');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.mimetype.toLowerCase())) {
      return callback(new Error('Receipt must be a JPG, PNG, WEBP, or PDF file.'));
    }
    return callback(null, true);
  },
});

router.post('/upload-receipt', upload.single('file'), uploadReceipt);
router.get('/analytics', getExpenseAnalytics);
router.get('/overview', getExpenseOverview);
router.get('/reports', getExpenseReport);
router.use('/categories', categoryRoutes);
router.use('/recurring', recurringRoutes);
router.route('/').get(getExpenses).post(createExpense);
router.get('/:id', getExpenseById);
router.put('/:id', updateExpense);
router.patch('/:id/cancel', cancelExpense);
router.post('/:id/payments', recordExpensePayment);

module.exports = router;
