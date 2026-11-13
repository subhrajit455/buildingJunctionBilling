const { z } = require('zod');

const saleItemInputSchema = z.object({
  productId: z.string().optional().nullable(),
  productName: z.string().trim().optional(),
  hsn: z.string().trim().optional(),
  unit: z.string().min(1, 'Unit is required').trim(),
  quantity: z.coerce.number().positive('Quantity must be greater than 0'),
  rate: z.coerce.number().min(0, 'Rate cannot be negative'),
  gstRate: z.coerce.number().optional().default(0),
});

const paymentRecordSchema = z.object({
  date: z.string().or(z.date()).optional(),
  amount: z.coerce.number().positive('Payment amount must be greater than 0'),
  paymentMode: z.string().trim().default('Cash'),
  note: z.string().trim().default(''),
});

const billAttachmentSchema = z.object({
  fileId: z.string().optional().default(''),
  fileName: z.string().optional().default(''),
  fileUrl: z.string().optional().default(''),
  fileType: z.string().optional().default(''),
  mimeType: z.string().optional().default(''),
  size: z.coerce.number().optional().default(0),
  uploadedAt: z.string().or(z.date()).optional().nullable(),
}).optional().nullable();

const saleInputSchema = z.object({
  customerId: z.string().min(1, 'Customer is required'),
  customerName: z.string().trim().optional(),
  customerPhone: z.string().trim().optional(),
  customerAddress: z.string().trim().optional(),
  invoiceNo: z.string().trim().optional(),
  date: z.string().or(z.date()).optional(),
  items: z.array(saleItemInputSchema).min(1, 'Invoice must have at least one line item'),
  paidAmount: z.coerce.number().min(0, 'Paid amount cannot be negative').default(0),
  paymentMode: z.string().trim().default('Cash'),
  payments: z.array(paymentRecordSchema).optional(),
  notes: z.string().trim().default(''),
  quotationId: z.string().optional().nullable(),
  isHistorical: z.boolean().optional().default(false),
  billAttachment: billAttachmentSchema,
});

module.exports = {
  saleInputSchema,
};

