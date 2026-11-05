const express = require('express');
const router = express.Router();
const {
  createSale,
  getSales,
  getSaleById,
  deleteSale,
} = require('../controllers/saleController');

router.route('/')
  .get(getSales)
  .post(createSale);

router.route('/:id')
  .get(getSaleById)
  .delete(deleteSale);

module.exports = router;

