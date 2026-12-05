const express = require('express');
const {
  getRecurringExpenses,
  createRecurringExpense,
  updateRecurringExpense,
  setRecurringExpenseStatus,
} = require('../controllers/recurringExpenseController');

const router = express.Router();

router.route('/').get(getRecurringExpenses).post(createRecurringExpense);
router.put('/:id', updateRecurringExpense);
router.patch('/:id/status', setRecurringExpenseStatus);

module.exports = router;
