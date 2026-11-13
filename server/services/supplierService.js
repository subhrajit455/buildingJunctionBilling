const mongoose = require('mongoose');
const Supplier = require('../models/Supplier');
const LedgerEntry = require('../models/LedgerEntry');
const Purchase = require('../models/Purchase');
const { round } = require('../utils/money');
const { parseTransactionDate } = require('../utils/date');

/**
 * Create a new supplier.
 */
const createSupplier = async (data) => {
  const supplier = await Supplier.create({
    name: data.name,
    phone: data.phone || '',
    email: data.email || '',
    address: data.address || '',
    state: data.state || '',
    gstin: data.gstin ? data.gstin.toUpperCase() : '',
    openingBalance: round(data.openingBalance || 0, 2),
    isActive: data.isActive !== undefined ? data.isActive : true,
  });

  return supplier;
};

/**
 * Update supplier details.
 */
const updateSupplier = async (id, data) => {
  const supplier = await Supplier.findById(id);
  if (!supplier) {
    throw new Error('Supplier not found');
  }

  // If opening balance changed, verify if ledger entries already exist
  if (data.openingBalance !== undefined && data.openingBalance !== supplier.openingBalance) {
    const entryCount = await LedgerEntry.countDocuments({
      partyType: 'supplier',
      partyId: supplier._id,
    });
    if (entryCount > 0) {
      throw new Error(
        'Cannot modify opening balance after ledger transactions have been recorded'
      );
    }
    supplier.openingBalance = round(data.openingBalance, 2);
  }

  supplier.name = data.name !== undefined ? data.name : supplier.name;
  supplier.phone = data.phone !== undefined ? data.phone : supplier.phone;
  supplier.email = data.email !== undefined ? data.email : supplier.email;
  supplier.address = data.address !== undefined ? data.address : supplier.address;
  supplier.state = data.state !== undefined ? data.state : supplier.state;
  if (data.gstin !== undefined) {
    supplier.gstin = data.gstin.toUpperCase();
  }
  if (data.isActive !== undefined) {
    supplier.isActive = data.isActive;
  }

  await supplier.save();
  return supplier;
};

/**
 * Toggle supplier active/archived status.
 */
const toggleSupplierStatus = async (id, isActive) => {
  const supplier = await Supplier.findById(id);
  if (!supplier) {
    throw new Error('Supplier not found');
  }

  supplier.isActive = typeof isActive === 'boolean' ? isActive : !supplier.isActive;
  await supplier.save();
  return supplier;
};

/**
 * Calculates current supplier balance from opening balance and all ledger entries.
 * Rules:
 *  - Credit increases what we owe the supplier.
 *  - Debit reduces what we owe the supplier.
 *  - Balance = openingBalance + totalCredit - totalDebit
 *  - Positive = we owe supplier. Negative = advance balance.
 *
 * @param {string|mongoose.Types.ObjectId} supplierId
 * @param {mongoose.ClientSession} [session]
 * @returns {Promise<number>}
 */
const calculateSupplierBalance = async (supplierId, session = null) => {
  const supplier = await Supplier.findById(supplierId).session(session).lean();
  if (!supplier) {
    return 0;
  }

  const agg = LedgerEntry.aggregate([
    {
      $match: {
        partyType: 'supplier',
        partyId: supplier._id,
        refType: { $ne: 'opening' },
      },
    },
    {
      $group: {
        _id: '$partyId',
        totalDebit: {
          $sum: { $cond: [{ $eq: ['$type', 'debit'] }, '$amount', 0] },
        },
        totalCredit: {
          $sum: { $cond: [{ $eq: ['$type', 'credit'] }, '$amount', 0] },
        },
      },
    },
  ]);

  if (session) {
    agg.session(session);
  }

  const result = await agg;
  const opening = supplier.openingBalance || 0;
  if (!result || result.length === 0) {
    return round(opening, 2);
  }

  const { totalDebit, totalCredit } = result[0];
  return round(opening + totalCredit - totalDebit, 2);
};

/**
 * Get all suppliers with current balance, search, and pagination.
 */
const getSuppliers = async ({ search, status, page = 1, limit = 20 }) => {
  const query = {};

  if (status === 'archived') {
    query.isActive = false;
  } else if (status === 'all') {
    // Both active and archived
  } else {
    query.isActive = true;
  }

  if (search && search.trim()) {
    const reg = new RegExp(search.trim().replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&'), 'i');
    query.$or = [{ name: reg }, { phone: reg }, { gstin: reg }];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [suppliers, total] = await Promise.all([
    Supplier.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean(),
    Supplier.countDocuments(query),
  ]);

  // Attach true current balance to each supplier via ledger aggregation
  const supplierIds = suppliers.map((s) => s._id);
  const ledgerAgg = await LedgerEntry.aggregate([
    {
      $match: {
        partyType: 'supplier',
        partyId: { $in: supplierIds },
        refType: { $ne: 'opening' },
      },
    },
    {
      $group: {
        _id: '$partyId',
        totalDebit: {
          $sum: { $cond: [{ $eq: ['$type', 'debit'] }, '$amount', 0] },
        },
        totalCredit: {
          $sum: { $cond: [{ $eq: ['$type', 'credit'] }, '$amount', 0] },
        },
      },
    },
  ]);

  const ledgerMap = new Map();
  for (const row of ledgerAgg) {
    ledgerMap.set(row._id.toString(), row);
  }

  const suppliersWithBalance = suppliers.map((sup) => {
    const row = ledgerMap.get(sup._id.toString()) || { totalDebit: 0, totalCredit: 0 };
    const opening = round(sup.openingBalance || 0, 2);
    const currentBalance = round(opening + (row.totalCredit || 0) - (row.totalDebit || 0), 2);

    return {
      ...sup,
      currentBalance,
    };
  });

  return {
    data: suppliersWithBalance,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  };
};

/**
 * Get supplier by ID with current balance.
 */
const getSupplierById = async (id) => {
  const supplier = await Supplier.findById(id).lean();
  if (!supplier) {
    throw new Error('Supplier not found');
  }

  const currentBalance = await calculateSupplierBalance(supplier._id);

  return {
    ...supplier,
    currentBalance,
  };
};

/**
 * Record a payment to a supplier in a MongoDB transaction.
 * Overpayment is allowed (balance goes negative = advance), returning a warning.
 */
const recordSupplierPayment = async (supplierId, amount, paymentMode, date, note) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const supplier = await Supplier.findById(supplierId).session(session);
    if (!supplier) {
      throw new Error('Supplier not found');
    }
    if (!supplier.isActive) {
      throw new Error(`Supplier "${supplier.name}" is archived/inactive`);
    }

    const payAmount = round(amount, 2);
    if (payAmount <= 0) {
      throw new Error('Payment amount must be greater than 0');
    }

    const paymentDate = date ? parseTransactionDate(date) : new Date();

    // Ensure opening entry exists if openingBalance != 0
    const entryCount = await LedgerEntry.countDocuments({
      partyType: 'supplier',
      partyId: supplier._id,
    }).session(session);

    let lastBalance = 0;

    if (entryCount === 0 && Number(supplier.openingBalance) !== 0) {
      lastBalance = round(supplier.openingBalance, 2);
      await LedgerEntry.create(
        [
          {
            partyType: 'supplier',
            partyId: supplier._id,
            date: supplier.createdAt || paymentDate,
            type: supplier.openingBalance >= 0 ? 'credit' : 'debit',
            amount: Math.abs(supplier.openingBalance),
            refType: 'opening',
            refId: supplier._id,
            narration: 'Opening balance',
            balanceAfter: lastBalance,
          },
        ],
        { session }
      );
    } else {
      lastBalance = await calculateSupplierBalance(supplier._id, session);
    }

    const newBalance = round(lastBalance - payAmount, 2);

    const [entry] = await LedgerEntry.create(
      [
        {
          partyType: 'supplier',
          partyId: supplier._id,
          date: paymentDate,
          type: 'debit',
          amount: payAmount,
          refType: 'payment',
          refId: null,
          narration: note || `Payment to supplier via ${paymentMode}`,
          balanceAfter: newBalance,
        },
      ],
      { session }
    );

    const finalBalance = await recalculateSupplierLedger(supplier._id, session);

    await session.commitTransaction();

    const isOverpayment = finalBalance < 0;

    return {
      success: true,
      entry,
      currentBalance: finalBalance,
      warning: isOverpayment,
      warningMessage: isOverpayment
        ? `Payment exceeds previous balance. Supplier now has an advance balance of ₹${Math.abs(
            finalBalance
          )}.`
        : null,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Reconciles supplier payments against active purchase bills.
 * DEPRECATED: Purchase.paidAmount and dueAmount are immutable snapshots set at creation.
 * Standalone payments and subsequent purchases never mutate existing purchase documents.
 */
const reconcileSupplierPurchases = async () => {};

/**
 * Get supplier ledger statement for a date range with running balance.
 */
const getSupplierLedger = async (supplierId, from, to, page, limit, sort = 'asc') => {
  const supplier = await Supplier.findById(supplierId).lean();
  if (!supplier) {
    throw new Error('Supplier not found');
  }

  // 1. Calculate opening balance for the selected range
  let rangeOpeningBalance = round(supplier.openingBalance || 0, 2);

  if (from) {
    const fromDate = new Date(from);
    // Find the latest entry prior to 'from'
    const priorEntry = await LedgerEntry.findOne({
      partyType: 'supplier',
      partyId: supplier._id,
      date: { $lt: fromDate },
    })
      .sort({ date: -1, createdAt: -1 })
      .lean();

    if (priorEntry) {
      rangeOpeningBalance = priorEntry.balanceAfter;
    }
  }

  // 2. Fetch all entries within the date range in chronological order
  const dateFilter = {};
  if (from) {
    dateFilter.$gte = new Date(from);
  }
  if (to) {
    const toDate = new Date(to);
    toDate.setHours(23, 59, 59, 999);
    dateFilter.$lte = toDate;
  }

  const query = {
    partyType: 'supplier',
    partyId: supplier._id,
  };

  if (from || to) {
    query.date = dateFilter;
  }

  const rawEntries = await LedgerEntry.find(query)
    .sort({ date: 1, createdAt: 1, _id: 1 })
    .lean();

  // 3. Dynamically compute running balance chronologically
  let running = rangeOpeningBalance;
  let totalDebits = 0;
  let totalCredits = 0;

  const entriesWithRunning = [];
  for (const entry of rawEntries) {
    if (entry.refType === 'opening') {
      running = entry.type === 'credit' ? round(entry.amount, 2) : round(-entry.amount, 2);
      if (entry.type === 'credit') {
        totalCredits = round(totalCredits + entry.amount, 2);
      } else {
        totalDebits = round(totalDebits + entry.amount, 2);
      }
    } else if (entry.type === 'credit') {
      running = round(running + entry.amount, 2);
      totalCredits = round(totalCredits + entry.amount, 2);
    } else {
      running = round(running - entry.amount, 2);
      totalDebits = round(totalDebits + entry.amount, 2);
    }

    entriesWithRunning.push({
      ...entry,
      balanceAfter: running,
    });
  }

  const closingBalance =
    entriesWithRunning.length > 0
      ? entriesWithRunning[entriesWithRunning.length - 1].balanceAfter
      : rangeOpeningBalance;

  // 4. Return sequential chronological flow if sort === 'asc' (otherwise newest first)
  const displayEntries = sort === 'asc' ? entriesWithRunning : [...entriesWithRunning].reverse();
  const total = displayEntries.length;
  const pageNum = parseInt(page, 10);
  const limitNum = parseInt(limit, 10) || 30;
  const pagedEntries = pageNum
    ? displayEntries.slice((pageNum - 1) * limitNum, pageNum * limitNum)
    : displayEntries;

  return {
    supplier: {
      _id: supplier._id,
      name: supplier.name,
      phone: supplier.phone,
      gstin: supplier.gstin,
      currentBalance: closingBalance,
    },
    openingBalance: rangeOpeningBalance,
    entries: pagedEntries,
    pagination: {
      total,
      page: pageNum || 1,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
    closingBalance,
    totalDebits,
    totalCredits,
  };
};

/**
 * Recalculates and saves running balances for all ledger entries of a supplier
 * in strict chronological order starting from opening balance.
 *
 * @param {string|mongoose.Types.ObjectId} supplierId
 * @param {mongoose.ClientSession} [session]
 * @returns {Promise<number>} final balance
 */
const recalculateSupplierLedger = async (supplierId, session = null) => {
  const supplier = await Supplier.findById(supplierId).session(session);
  if (!supplier) return 0;

  const entriesQuery = LedgerEntry.find({
    partyType: 'supplier',
    partyId: supplier._id,
  }).sort({ date: 1, createdAt: 1, _id: 1 });

  if (session) {
    entriesQuery.session(session);
  }

  const entries = await entriesQuery;
  let running = round(supplier.openingBalance || 0, 2);

  for (const entry of entries) {
    if (entry.refType === 'opening') {
      running = entry.type === 'credit' ? round(entry.amount, 2) : round(-entry.amount, 2);
    } else if (entry.type === 'credit') {
      running = round(running + entry.amount, 2);
    } else {
      running = round(running - entry.amount, 2);
    }

    if (entry.balanceAfter !== running) {
      entry.balanceAfter = running;
      await entry.save({ session });
    }
  }

  return running;
};

module.exports = {
  calculateSupplierBalance,
  createSupplier,
  updateSupplier,
  toggleSupplierStatus,
  getSuppliers,
  getSupplierById,
  recordSupplierPayment,
  reconcileSupplierPurchases,
  getSupplierLedger,
  recalculateSupplierLedger,
};

