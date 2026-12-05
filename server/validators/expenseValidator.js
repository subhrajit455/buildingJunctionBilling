const { z } = require('zod');
const { round } = require('../utils/money');

const dateSchema = z.union([
  z.date(),
  z.string().refine((value) => {
    if (Number.isNaN(Date.parse(value))) return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return true;
    return new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
  }, 'Enter a valid date'),
]);

const nullableDateSchema = dateSchema.nullable().optional();
const paymentMethods = ['Cash', 'Bank Transfer', 'UPI', 'Debit Card', 'Credit Card', 'Card', 'Cheque', 'Other'];

const receiptSchema = z
  .object({
    fileId: z.string().optional().default(''),
    fileName: z.string().optional().default(''),
    fileUrl: z.string().url().optional().or(z.literal('')).default(''),
    fileType: z.string().optional().default(''),
    mimeType: z.string().optional().default(''),
    size: z.coerce.number().nonnegative().optional().default(0),
    uploadedAt: dateSchema.optional().nullable(),
  })
  .optional()
  .nullable();

const categorySchema = z.string().trim().min(1, 'Select an expense category').max(100);
const amountSchema = z.coerce
  .number()
  .finite()
  .positive('Amount must be greater than 0')
  .refine((value) => round(value) >= 0.01, 'Amount must be at least 0.01');

const expenseInputSchema = z.object({
  title: z.string().trim().max(200).optional().default(''),
  date: dateSchema.optional(),
  dueDate: nullableDateSchema,
  category: categorySchema,
  amount: amountSchema,
  payee: z.string().trim().max(200).optional().default(''),
  paymentMethod: z.enum(paymentMethods).default('Cash'),
  paidAmount: z.coerce.number().finite().nonnegative().optional().default(0),
  initialPaymentKey: z.string().min(8).max(128).optional(),
  transactionReference: z.string().trim().max(200).optional().default(''),
  description: z.string().trim().max(2000).optional().default(''),
  notes: z.string().trim().max(2000).optional().default(''),
  receipt: receiptSchema,
});

const expenseUpdateSchema = expenseInputSchema.omit({
  paidAmount: true,
  initialPaymentKey: true,
});

const paymentInputSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  amount: amountSchema,
  date: dateSchema.optional(),
  paymentMethod: z.enum(paymentMethods),
  reference: z.string().trim().max(200).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
});

const expenseCategoryInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(300).optional().default(''),
});

const recurringExpenseInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: categorySchema,
  amount: amountSchema,
  frequency: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'yearly']),
  startDate: dateSchema,
  endDate: nullableDateSchema,
  nextDueDate: dateSchema.optional(),
  payee: z.string().trim().max(200).optional().default(''),
  paymentMethod: z.enum(paymentMethods).default('Cash'),
  reminderDaysBefore: z.coerce.number().int().min(0).max(365).optional().default(0),
  description: z.string().trim().max(2000).optional().default(''),
});

const recurringExpenseUpdateSchema = recurringExpenseInputSchema.partial();

const recurringStatusSchema = z.object({
  status: z.enum(['active', 'paused']),
});

module.exports = {
  dateSchema,
  expenseInputSchema,
  expenseUpdateSchema,
  paymentInputSchema,
  expenseCategoryInputSchema,
  recurringExpenseInputSchema,
  recurringExpenseUpdateSchema,
  recurringStatusSchema,
};
