const express = require('express');
const {
  getExpenseCategories,
  createExpenseCategory,
  updateExpenseCategory,
  setExpenseCategoryStatus,
} = require('../controllers/expenseCategoryController');

const router = express.Router();

router.route('/').get(getExpenseCategories).post(createExpenseCategory);
router.put('/:id', updateExpenseCategory);
router.patch('/:id/status', setExpenseCategoryStatus);

module.exports = router;
