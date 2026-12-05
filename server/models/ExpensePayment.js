const mongoose = require('mongoose');

const expensePaymentSchema = new mongoose.Schema(
  {
    expenseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Expense',
      required: true,
      index: true,
    },
    idempotencyKey: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0.01 },
    date: { type: Date, required: true, index: true },
    paymentMethod: {
      type: String,
      enum: ['Cash', 'Bank Transfer', 'UPI', 'Debit Card', 'Credit Card', 'Card', 'Cheque', 'Other'],
      required: true,
    },
    reference: { type: String, trim: true, maxlength: 200, default: '' },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    source: { type: String, enum: ['initial', 'manual', 'recurring'], default: 'manual' },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

expensePaymentSchema.index({ expenseId: 1, idempotencyKey: 1 }, { unique: true });

module.exports =
  mongoose.models.ExpensePayment || mongoose.model('ExpensePayment', expensePaymentSchema);
