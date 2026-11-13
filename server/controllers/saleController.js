const { saleInputSchema } = require('../validators/saleValidator');
const saleService = require('../services/saleService');
const { uploadToVaisBucket } = require('../services/vaisBucketService');

// @desc    Upload a standalone bill file to VaisBucket (during invoice creation)
// @route   POST /api/sales/upload-bill
// @access  Protected
const uploadTempAttachment = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file uploaded',
      });
    }

    const uploaded = await uploadToVaisBucket({
      buffer: req.file.buffer,
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      visibility: 'public',
    });

    res.status(201).json({
      success: true,
      message: 'Bill attachment uploaded to VaisBucket successfully',
      data: {
        fileId: uploaded.fileId,
        fileName: uploaded.fileName || req.file.originalname,
        fileUrl: uploaded.fileUrl,
        fileType: uploaded.fileType || (req.file.mimetype.startsWith('image/') ? 'image' : 'document'),
        mimeType: uploaded.mimeType || req.file.mimetype,
        size: uploaded.size || req.file.size,
        uploadedAt: uploaded.uploadedAt || new Date().toISOString(),
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Upload and attach bill file to an existing sale
// @route   POST /api/sales/:id/attachment
// @access  Protected
const uploadBillAttachment = async (req, res, next) => {
  try {
    let attachmentData;

    if (req.file) {
      const uploaded = await uploadToVaisBucket({
        buffer: req.file.buffer,
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        visibility: 'public',
      });

      attachmentData = {
        fileId: uploaded.fileId,
        fileName: uploaded.fileName || req.file.originalname,
        fileUrl: uploaded.fileUrl,
        fileType: uploaded.fileType || (req.file.mimetype.startsWith('image/') ? 'image' : 'document'),
        mimeType: uploaded.mimeType || req.file.mimetype,
        size: uploaded.size || req.file.size,
        uploadedAt: uploaded.uploadedAt || new Date(),
      };
    } else if (req.body?.fileUrl) {
      attachmentData = req.body;
    } else {
      return res.status(400).json({
        success: false,
        message: 'No file or attachment data provided',
      });
    }

    const updatedSale = await saleService.attachBillToSale(req.params.id, attachmentData);

    res.status(200).json({
      success: true,
      message: 'Bill attached to invoice successfully',
      data: updatedSale,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Remove bill attachment from an existing sale
// @route   DELETE /api/sales/:id/attachment
// @access  Protected
const removeBillAttachment = async (req, res, next) => {
  try {
    const updatedSale = await saleService.removeBillAttachment(req.params.id);
    res.status(200).json({
      success: true,
      message: 'Bill attachment removed successfully',
      data: updatedSale,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create a new sale invoice
// @route   POST /api/sales
// @access  Protected
const createSale = async (req, res, next) => {
  try {
    const parsed = saleInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.errors[0]?.message || 'Validation error',
        errors: parsed.error.errors,
      });
    }

    const sale = await saleService.createSale(parsed.data);
    res.status(201).json({
      success: true,
      message: 'Sale invoice created successfully',
      data: sale,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get sales list
// @route   GET /api/sales
// @access  Protected
const getSales = async (req, res, next) => {
  try {
    const result = await saleService.getSales({
      search: req.query.search,
      sortBy: req.query.sortBy,
      sortOrder: req.query.sortOrder,
      page: req.query.page,
      limit: req.query.limit,
    });
    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single sale by ID
// @route   GET /api/sales/:id
// @access  Protected
const getSaleById = async (req, res, next) => {
  try {
    const sale = await saleService.getSaleById(req.params.id);
    res.status(200).json({
      success: true,
      data: sale,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update a sale invoice
// @route   PUT /api/sales/:id
// @access  Protected
const updateSale = async (req, res, next) => {
  try {
    const parsed = saleInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.errors[0]?.message || 'Validation error',
        errors: parsed.error.errors,
      });
    }

    const sale = await saleService.updateSale(req.params.id, parsed.data);
    res.status(200).json({
      success: true,
      message: 'Sale invoice updated successfully',
      data: sale,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete a sale invoice
// @route   DELETE /api/sales/:id
// @access  Protected
const deleteSale = async (req, res, next) => {
  try {
    const result = await saleService.deleteSale(req.params.id);
    res.status(200).json({
      success: true,
      message: `Invoice ${result.invoiceNo} deleted successfully`,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createSale,
  updateSale,
  getSales,
  getSaleById,
  deleteSale,
  uploadTempAttachment,
  uploadBillAttachment,
  removeBillAttachment,
};

