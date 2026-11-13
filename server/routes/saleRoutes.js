const express = require('express');
const router = express.Router();
const {
  createSale,
  updateSale,
  getSales,
  getSaleById,
  deleteSale,
} = require('../controllers/saleController');
const { storePdf } = require('../utils/pdfTempStore');

// Temporary PDF storage route for Android WebView downloads (auth protected)
router.post('/pdf-temp', express.json({ limit: '20mb' }), (req, res, next) => {
  try {
    const { filename, base64 } = req.body;
    if (!base64) {
      return res.status(400).json({ success: false, message: 'base64 PDF data is required' });
    }
    const token = storePdf({ filename, base64 });
    return res.json({ success: true, token });
  } catch (err) {
    next(err);
  }
});

router.route('/')
  .get(getSales)
  .post(createSale);

router.route('/:id')
  .get(getSaleById)
  .put(updateSale)
  .delete(deleteSale);

module.exports = router;

