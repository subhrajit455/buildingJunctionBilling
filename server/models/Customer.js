const mongoose = require('mongoose');

const customerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Customer name is required'],
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    state: {
      type: String,
      trim: true,
      default: '',
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    openingBalance: {
      type: Number,
      default: 0,
    },
    openingBalanceDate: {
      type: Date,
      default: null,
    },
    openingBalanceNotes: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

customerSchema.index(
  { name: 1 },
  { collation: { locale: 'en', strength: 2 } }
);

module.exports = mongoose.models.Customer || mongoose.model('Customer', customerSchema);

