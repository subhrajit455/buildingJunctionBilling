const mongoose = require('mongoose');

const expenseCategorySchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, required: true, maxlength: 100 },
    normalizedName: { type: String, required: true },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    isActive: { type: Boolean, default: true, index: true },
    isSuggested: { type: Boolean, default: false },
  },
  { timestamps: true }
);

expenseCategorySchema.index({ normalizedName: 1 }, { unique: true });
expenseCategorySchema.index({ isActive: 1, name: 1 });

module.exports =
  mongoose.models.ExpenseCategory || mongoose.model('ExpenseCategory', expenseCategorySchema);
