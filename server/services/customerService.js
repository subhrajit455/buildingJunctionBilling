const mongoose = require('mongoose');
const Customer = require('../models/Customer');
const LedgerEntry = require('../models/LedgerEntry');
const Sale = require('../models/Sale');
const { round } = require('../utils/money');
const { parseTransactionDate } = require('../utils/date');

const escapeRegex = (text) => text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

/**
 * Create a new customer.
 */
const createCustomer = async (data) => {
  const customer = await Customer.create({
    name: data.name,
    phone: data.phone || '',
    address: data.address || '',
    state: data.state || '',
    gstin: data.gstin ? data.gstin.toUpperCase() : '',
    openingBalance: round(data.openingBalance || 0, 2),
    openingBalanceDate: data.openingBalanceDate ? new Date(data.openingBalanceDate) : null,
    openingBalanceNotes: data.openingBalanceNotes || '',
    isActive: data.isActive !== undefined ? data.isActive : true,
  });

  return customer;
};

/**
 * Update customer details.
 */
const updateCustomer = async (id, data) => {
  const customer = await Customer.findById(id);
  if (!customer) {
    throw new Error('Customer not found');
  }

  if (data.name !== undefined) customer.name = data.name;
  if (data.phone !== undefined) customer.phone = data.phone;
  if (data.address !== undefined) customer.address = data.address;
  if (data.state !== undefined) customer.state = data.state;
  if (data.gstin !== undefined) customer.gstin = data.gstin.toUpperCase();
  if (data.openingBalance !== undefined) customer.openingBalance = round(data.openingBalance, 2);
  if (data.openingBalanceDate !== undefined) {
    customer.openingBalanceDate = data.openingBalanceDate ? new Date(data.openingBalanceDate) : null;
  }
  if (data.openingBalanceNotes !== undefined) customer.openingBalanceNotes = data.openingBalanceNotes;
  if (data.isActive !== undefined) customer.isActive = data.isActive;

  await customer.save();
  return customer;
};

/**
 * Calculates current customer balance mathematically:
 * Current Balance = Opening Balance + Sum(Debits) - Sum(Credits)
 * Positive balance = Customer owes us (Receivable)
 * Negative balance = Customer has advance credit
 */
const calculateCustomerBalance = async (customerId, session = null) => {
  const customer = await Customer.findById(customerId).session(session).lean();
  if (!customer) return 0;

  const match = {
    partyType: 'customer',
    partyId: new mongoose.Types.ObjectId(customerId),
    refType: { $ne: 'opening' },
  };

  const agg = LedgerEntry.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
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
  const opening = customer.openingBalance || 0;
  if (!result || result.length === 0) {
    return round(opening, 2);
  }

  const { totalDebit, totalCredit } = result[0];
  return round(opening + totalDebit - totalCredit, 2);
};

/**
 * Get all customers with search and current balances.
 */
const getCustomers = async ({ search = '', status = 'active', page = 1, limit = 50 }) => {
  const query = {};

  if (status === 'archived') {
    query.isActive = false;
  } else if (status === 'all') {
    // Both active and archived
  } else {
    query.isActive = true;
  }

  if (search && search.trim()) {
    const reg = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [{ name: reg }, { phone: reg }, { gstin: reg }];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));
  const skip = (pageNum - 1) * limitNum;

  const [customers, total] = await Promise.all([
    Customer.find(query).sort({ name: 1 }).skip(skip).limit(limitNum).lean(),
    Customer.countDocuments(query),
  ]);

  const customersWithBalance = await Promise.all(
    customers.map(async (cust) => {
      const currentBalance = await calculateCustomerBalance(cust._id);

      return {
        ...cust,
        currentBalance,
      };
    })
  );

  return {
    data: customersWithBalance,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  };
};

/**
 * Get single customer by ID with balance.
 */
const getCustomerById = async (id) => {
  const customer = await Customer.findById(id).lean();
  if (!customer) {
    throw new Error('Customer not found');
  }

  const currentBalance = await calculateCustomerBalance(customer._id);

  return {
    ...customer,
    currentBalance,
  };
};

/**
 * Record a payment from a customer (CREDIT) in a transaction.
 */
const recordCustomerPayment = async (customerId, { amount, paymentMode = 'Cash', date, note = '' }) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const customer = await Customer.findById(customerId).session(session);
    if (!customer) {
      throw new Error('Customer not found');
    }

    const payAmount = round(amount, 2);
    if (payAmount <= 0) {
      throw new Error('Payment amount must be greater than 0');
    }

    const paymentDate = date ? parseTransactionDate(date) : new Date();

    // Check balance inside the transaction
    const lastBalance = await calculateCustomerBalance(customer._id, session);

    // Customer ledger: payment = CREDIT (reduces what they owe us)
    const newBalance = round(lastBalance - payAmount, 2);

    const [entry] = await LedgerEntry.create(
      [
        {
          partyType: 'customer',
          partyId: customer._id,
          date: paymentDate,
          type: 'credit',
          amount: payAmount,
          refType: 'payment',
          refId: null,
          narration: note || `Payment received via ${paymentMode}`,
          balanceAfter: newBalance,
        },
      ],
      { session }
    );

    const finalBalance = await recalculateCustomerLedger(customer._id, session);

    await session.commitTransaction();

    return {
      success: true,
      entry,
      currentBalance: finalBalance,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Reconciles customer payments against sales invoices.
 * DEPRECATED: Sale.paidAmount and dueAmount are immutable snapshots set at creation.
 * Standalone customer payments and subsequent sales never mutate existing sale documents.
 */
const reconcileCustomerInvoices = async () => {};

/**
 * Get customer ledger statement with recalculated chronological running balances.
 */
const getCustomerLedger = async (customerId, { page, limit, sort = 'desc' } = {}) => {
  const customer = await Customer.findById(customerId).lean();
  if (!customer) {
    throw new Error('Customer not found');
  }

  // Fetch all entries in chronological order
  const rawEntries = await LedgerEntry.find({
    partyType: 'customer',
    partyId: customer._id,
  })
    .sort({ date: 1, createdAt: 1, _id: 1 })
    .lean();

  let running = round(customer.openingBalance || 0, 2);
  const entriesWithRunning = [];

  // If customer has an openingBalance, add a visible opening entry row
  if (customer.openingBalance && customer.openingBalance !== 0) {
    const isDebit = customer.openingBalance > 0;
    entriesWithRunning.push({
      _id: 'opening-balance-entry',
      date: customer.openingBalanceDate || customer.createdAt,
      type: isDebit ? 'debit' : 'credit',
      amount: Math.abs(customer.openingBalance),
      refType: 'opening',
      refId: 'OPENING',
      narration: customer.openingBalanceNotes?.trim() || 'Opening Balance B/F',
      balanceAfter: customer.openingBalance,
      isOpeningEntry: true,
    });
  }

  rawEntries.forEach((entry) => {
    if (entry.type === 'debit') {
      running = round(running + entry.amount, 2);
    } else {
      running = round(running - entry.amount, 2);
    }
    entriesWithRunning.push({
      ...entry,
      balanceAfter: running,
    });
  });

  // Return sequential chronological flow if sort === 'asc' (otherwise newest first)
  const entriesForDisplay = sort === 'asc' ? entriesWithRunning : [...entriesWithRunning].reverse();
  const total = entriesForDisplay.length;
  const pageNum = parseInt(page, 10);
  const limitNum = parseInt(limit, 10) || 30;
  const pagedEntries = pageNum
    ? entriesForDisplay.slice((pageNum - 1) * limitNum, pageNum * limitNum)
    : entriesForDisplay;

  return {
    customer: {
      ...customer,
      currentBalance: running,
    },
    entries: pagedEntries,
    pagination: {
      total,
      page: pageNum || 1,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  };
};

/**
 * Recalculates and saves running balances for all ledger entries of a customer
 * in strict chronological order starting from opening balance.
 *
 * @param {string|mongoose.Types.ObjectId} customerId
 * @param {mongoose.ClientSession} [session]
 * @returns {Promise<number>} final balance
 */
const recalculateCustomerLedger = async (customerId, session = null) => {
  const customer = await Customer.findById(customerId).session(session);
  if (!customer) return 0;

  const entriesQuery = LedgerEntry.find({
    partyType: 'customer',
    partyId: customer._id,
  }).sort({ date: 1, createdAt: 1, _id: 1 });

  if (session) {
    entriesQuery.session(session);
  }

  const entries = await entriesQuery;
  let running = round(customer.openingBalance || 0, 2);

  for (const entry of entries) {
    if (entry.refType === 'opening') {
      running = entry.type === 'debit' ? round(entry.amount, 2) : round(-entry.amount, 2);
    } else if (entry.type === 'debit') {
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
  createCustomer,
  updateCustomer,
  getCustomers,
  getCustomerById,
  calculateCustomerBalance,
  recordCustomerPayment,
  reconcileCustomerInvoices,
  getCustomerLedger,
  recalculateCustomerLedger,
};
