const Counter = require('../models/Counter');

/**
 * Atomically increments and retrieves the next sequence number for a counter name.
 *
 * @param {string} name - e.g. "PUR-2026", "INV"
 * @param {import('mongoose').ClientSession} session - Mongoose transaction session
 * @returns {Promise<number>}
 */
const getNextSequence = async (name, session) => {
  const counter = await Counter.findOneAndUpdate(
    { name },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, session }
  );
  return counter.seq;
};

/**
 * Generates document numbers in format PUR-YYYY-0001
 * Self-healing: if the sequence already exists, syncs Counter to max existing number.
 *
 * @param {import('mongoose').ClientSession} [session]
 * @param {Date|string} date
 * @returns {Promise<string>}
 */
const generatePurchaseNo = async (session, date = new Date()) => {
  const Purchase = require('../models/Purchase');
  const year = new Date(date).getFullYear();
  const counterName = `PUR-${year}`;

  let attempts = 0;
  while (attempts < 10) {
    attempts++;
    const seq = await getNextSequence(counterName, session);
    const purchaseNo = `PUR-${year}-${String(seq).padStart(4, '0')}`;

    const query = Purchase.findOne({ purchaseNo });
    if (session) query.session(session);
    const exists = await query.lean();

    if (!exists) {
      return purchaseNo;
    }

    // Sync counter to the highest existing sequence
    const regex = new RegExp(`^PUR-${year}-\\d+$`);
    const latest = await Purchase.findOne({ purchaseNo: regex })
      .sort({ purchaseNo: -1 })
      .lean();

    if (latest) {
      const match = latest.purchaseNo.match(new RegExp(`^PUR-${year}-(\\d+)$`));
      if (match) {
        const maxSeq = parseInt(match[1], 10);
        await Counter.findOneAndUpdate(
          { name: counterName, seq: { $lt: maxSeq } },
          { $set: { seq: maxSeq } },
          { session }
        );
      }
    }
  }

  const fallbackSeq = await getNextSequence(counterName, session);
  return `PUR-${year}-${String(fallbackSeq).padStart(4, '0')}`;
};

/**
 * Generates invoice numbers in format INV-0001
 * Self-healing: if the sequence already exists, syncs Counter to max existing number.
 *
 * @param {import('mongoose').ClientSession} [session]
 * @returns {Promise<string>}
 */
const generateInvoiceNo = async (session) => {
  const Sale = require('../models/Sale');

  let attempts = 0;
  while (attempts < 10) {
    attempts++;
    const seq = await getNextSequence('INV', session);
    const invoiceNo = `INV-${String(seq).padStart(4, '0')}`;

    const query = Sale.findOne({ invoiceNo });
    if (session) query.session(session);
    const exists = await query.lean();

    if (!exists) {
      return invoiceNo;
    }

    // Sync counter to the highest existing sequence
    const latest = await Sale.findOne({ invoiceNo: /^INV-\d+$/ })
      .sort({ invoiceNo: -1 })
      .lean();

    if (latest) {
      const match = latest.invoiceNo.match(/^INV-(\d+)$/);
      if (match) {
        const maxSeq = parseInt(match[1], 10);
        await Counter.findOneAndUpdate(
          { name: 'INV', seq: { $lt: maxSeq } },
          { $set: { seq: maxSeq } },
          { session }
        );
      }
    }
  }

  const fallbackSeq = await getNextSequence('INV', session);
  return `INV-${String(fallbackSeq).padStart(4, '0')}`;
};

/**
 * Generates quotation numbers in format QUO-0001
 * Self-healing: if the sequence already exists, syncs Counter to max existing number.
 *
 * @param {import('mongoose').ClientSession} [session]
 * @returns {Promise<string>}
 */
const generateQuotationNo = async (session) => {
  const Quotation = require('../models/Quotation');

  let attempts = 0;
  while (attempts < 10) {
    attempts++;
    const seq = await getNextSequence('QUO', session);
    const quotationNo = `QUO-${String(seq).padStart(4, '0')}`;

    const query = Quotation.findOne({ quotationNo });
    if (session) query.session(session);
    const exists = await query.lean();

    if (!exists) {
      return quotationNo;
    }

    // Sync counter to the highest existing sequence
    const latest = await Quotation.findOne({ quotationNo: /^QUO-\d+$/ })
      .sort({ quotationNo: -1 })
      .lean();

    if (latest) {
      const match = latest.quotationNo.match(/^QUO-(\d+)$/);
      if (match) {
        const maxSeq = parseInt(match[1], 10);
        await Counter.findOneAndUpdate(
          { name: 'QUO', seq: { $lt: maxSeq } },
          { $set: { seq: maxSeq } },
          { session }
        );
      }
    }
  }

  const fallbackSeq = await getNextSequence('QUO', session);
  return `QUO-${String(fallbackSeq).padStart(4, '0')}`;
};

module.exports = {
  getNextSequence,
  generatePurchaseNo,
  generateInvoiceNo,
  generateQuotationNo,
};
