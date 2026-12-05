const mongoose = require('mongoose');
const paymentMethods = ['Cash', 'Bank Transfer', 'UPI', 'Debit Card', 'Credit Card', 'Card', 'Cheque', 'Other'];

const auditEntrySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ['created', 'updated', 'payment_recorded', 'cancelled', 'recurring_generated'],
      required: true,
    },
    date: { type: Date, default: Date.now },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const receiptSchema = new mongoose.Schema(
  {
    fileId: { type: String, default: '' },
    fileName: { type: String, default: '' },
    fileUrl: { type: String, default: '' },
    fileType: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    size: { type: Number, default: 0 },
    uploadedAt: { type: Date, default: null },
  },
  { _id: false }
);

const expenseSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, maxlength: 200, default: '' },
    date: { type: Date, default: Date.now, index: true },
    dueDate: { type: Date, default: null, index: true },
    category: { type: String, trim: true, required: true, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    payee: { type: String, trim: true, default: '' },
    paymentMethod: {
      type: String,
      enum: paymentMethods,
      required: true,
      default: 'Cash',
    },
    notes: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    transactionReference: { type: String, trim: true, maxlength: 200, default: '' },
    paidAmount: { type: Number, min: 0, default: 0 },
    remainingAmount: { type: Number, min: 0, default: null },
    paymentStatus: {
      type: String,
      enum: ['paid', 'pending', 'partial'],
      default: 'pending',
      index: true,
    },
    receipt: { type: receiptSchema, default: () => ({}) },
    status: { type: String, enum: ['active', 'cancelled'], default: 'active', index: true },
    cancelledAt: { type: Date, default: null },
    recurringExpenseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RecurringExpense',
      default: null,
      index: true,
    },
    recurringOccurrenceId: { type: String, default: undefined },
    auditTrail: { type: [auditEntrySchema], default: [] },
  },
  { timestamps: true }
);

expenseSchema.index({ status: 1, date: -1 });
expenseSchema.index({ status: 1, paymentStatus: 1, dueDate: 1 });
expenseSchema.index({ status: 1, category: 1, date: -1 });
expenseSchema.index({ recurringOccurrenceId: 1 }, { unique: true, sparse: true });

module.exports = mongoose.models.Expense || mongoose.model('Expense', expenseSchema);
