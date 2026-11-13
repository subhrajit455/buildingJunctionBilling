const express = require('express');
const router = express.Router();
const {
  getPurchases,
  getPurchaseById,
  createPurchase,
  updatePurchase,
  togglePurchaseStatus,
  cancelPurchase,
} = require('../controllers/purchaseController');

router.route('/')
  .get(getPurchases)
  .post(createPurchase);

router.route('/:id')
  .get(getPurchaseById)
  .put(updatePurchase);

router.patch('/:id/status', togglePurchaseStatus);
router.post('/:id/cancel', cancelPurchase);

module.exports = router;

