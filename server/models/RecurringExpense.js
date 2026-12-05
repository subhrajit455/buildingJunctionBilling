const mongoose = require('mongoose');

const recurringAuditSchema = new mongoose.Schema(
  {
    action: { type: String, enum: ['created', 'updated', 'paused', 'resumed', 'completed'], required: true },
    date: { type: Date, default: Date.now },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const recurringExpenseSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, required: true, maxlength: 200 },
    category: { type: String, trim: true, required: true, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    frequency: {
      type: String,
      enum: ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'],
      required: true,
    },
    startDate: { type: Date, required: true },
    endDate: { type: Date, default: null },
    nextDueDate: { type: Date, required: true, index: true },
    anchorDay: { type: Number, min: 1, max: 31, required: true },
    payee: { type: String, trim: true, maxlength: 200, default: '' },
    paymentMethod: {
      type: String,
      enum: ['Cash', 'Bank Transfer', 'UPI', 'Debit Card', 'Credit Card', 'Card', 'Cheque', 'Other'],
      default: 'Cash',
    },
    reminderDaysBefore: { type: Number, min: 0, max: 365, default: 0 },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    status: { type: String, enum: ['active', 'paused', 'completed'], default: 'active', index: true },
    auditTrail: { type: [recurringAuditSchema], default: [] },
  },
  { timestamps: true }
);

recurringExpenseSchema.index({ status: 1, nextDueDate: 1 });

module.exports =
  mongoose.models.RecurringExpense || mongoose.model('RecurringExpense', recurringExpenseSchema);
