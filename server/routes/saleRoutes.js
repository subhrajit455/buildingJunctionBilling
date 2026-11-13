const express = require('express');
const router = express.Router();
const multer = require('multer');
const {
  createSale,
  updateSale,
  getSales,
  getSaleById,
  deleteSale,
  uploadTempAttachment,
  uploadBillAttachment,
  removeBillAttachment,
} = require('../controllers/saleController');
const { storePdf } = require('../utils/pdfTempStore');

// Multer memory storage configuration for bill image & document uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15MB limit
  },
  fileFilter: (req, file, cb) => {
    const allowedMimes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/gif',
      'application/pdf',
    ];
    if (allowedMimes.includes(file.mimetype.toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PNG, JPG, JPEG, WEBP, and PDF files are allowed.'));
    }
  },
});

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

// VaisBucket Bill Attachment upload endpoints
router.post('/upload-bill', upload.single('file'), uploadTempAttachment);
router.post('/:id/attachment', upload.single('file'), uploadBillAttachment);
router.delete('/:id/attachment', removeBillAttachment);

router.route('/')
  .get(getSales)
  .post(createSale);

router.route('/:id')
  .get(getSaleById)
  .put(updateSale)
  .delete(deleteSale);

module.exports = router;

