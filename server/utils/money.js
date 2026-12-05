/**
 * Round a monetary value or rate to 2 decimal places.
 * Avoids floating-point inaccuracies like 0.1 + 0.2 !== 0.3.
 *
 * @param {number|string} amount
 * @param {number} decimals
 * @returns {number}
 */
const round = (amount, decimals = 2) => {
  const num = Number(amount);
  if (!Number.isFinite(num)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round((num + Number.EPSILON) * factor) / factor;
};

/**
 * Format currency with Indian grouping (₹)
 * @param {number} amount
 * @returns {string}
 */
const formatINR = (amount) => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }).format(round(amount));
};

/**
 * Round base quantity to 4 decimal places consistently across the app.
 *
 * @param {number|string} qty
 * @returns {number}
 */
const roundBaseQty = (qty) => round(qty, 4);

const sumRounded = (amounts) =>
  round(amounts.reduce((sum, amount) => sum + round(amount, 2), 0), 2);

const calculateLineGst = ({
  rate,
  quantity,
  discount = 0,
  gstRate = 0,
  gstPercent,
  isInterState = false,
}) => {
  const unitRate = round(rate, 2);
  const grossAmount = round(unitRate * Number(quantity), 2);
  const discountAmount = round(discount, 2);
  const discountValid = discountAmount >= 0 && discountAmount <= grossAmount;
  const taxableAmount = round(Math.max(0, grossAmount - discountAmount), 2);
  const percentage = Number(gstPercent ?? gstRate) || 0;
  const gstAmount = round((taxableAmount * percentage) / 100, 2);
  const cgst = isInterState ? 0 : round(gstAmount / 2, 2);
  const sgst = isInterState ? 0 : round(gstAmount - cgst, 2);
  const igst = isInterState ? gstAmount : 0;
  const lineTotal = round(taxableAmount + gstAmount, 2);

  return {
    rate: unitRate,
    discount: discountAmount,
    discountValid,
    gstRate: percentage,
    gstPercent: percentage,
    taxableAmount,
    gstAmount,
    cgst,
    sgst,
    igst,
    amount: lineTotal,
    lineTotal,
  };
};

const calculateGstTotals = ({ items, customerState = '', businessState = '' }) => {
  const normalizeState = (state) => (state || '').trim().toLowerCase();
  const isInterState =
    normalizeState(customerState) !== '' &&
    normalizeState(businessState) !== '' &&
    normalizeState(customerState) !== normalizeState(businessState);

  const calculatedItems = items.map((item) => ({
    ...item,
    ...calculateLineGst({ ...item, isInterState }),
  }));
  const subtotal = sumRounded(calculatedItems.map((item) => item.taxableAmount));
  const cgst = sumRounded(calculatedItems.map((item) => item.cgst));
  const sgst = sumRounded(calculatedItems.map((item) => item.sgst));
  const igst = sumRounded(calculatedItems.map((item) => item.igst));
  const totalGst = sumRounded([cgst, sgst, igst]);
  const grandTotal = sumRounded(calculatedItems.map((item) => item.lineTotal));

  return {
    isInterState,
    subtotal,
    cgst,
    sgst,
    igst,
    totalGst,
    grandTotal,
    items: calculatedItems,
  };
};

const calculatePaymentBalances = ({ grandTotal, paidAmount, customerBalance = 0 }) => {
  const total = round(grandTotal, 2);
  const paid = round(Math.max(0, Number(paidAmount) || 0), 2);
  const customerAdvance = round(Math.max(0, -(Number(customerBalance) || 0)), 2);
  const advanceToApply = round(Math.min(customerAdvance, Math.max(0, total - paid)), 2);

  return {
    paidAmount: paid,
    advanceToApply,
    balanceDue: round(Math.max(0, total - paid - advanceToApply), 2),
  };
};

const calculateExpensePaymentState = ({
  amount,
  paidAmount = 0,
  dueDate = null,
  asOf = new Date(),
}) => {
  const totalAmount = round(amount, 2);
  const paid = round(Math.max(0, Number(paidAmount) || 0), 2);
  const remainingAmount = round(Math.max(0, totalAmount - paid), 2);
  const today = new Date(asOf);
  today.setUTCHours(0, 0, 0, 0);
  const due = dueDate ? new Date(dueDate) : null;
  const overdue =
    remainingAmount > 0 &&
    due instanceof Date &&
    Number.isFinite(due.getTime()) &&
    due < today;

  return {
    amount: totalAmount,
    paidAmount: paid,
    remainingAmount,
    paymentStatus:
      remainingAmount === 0 ? 'paid' : overdue ? 'overdue' : paid > 0 ? 'partial' : 'pending',
  };
};

module.exports = {
  round,
  roundBaseQty,
  sumRounded,
  formatINR,
  calculateLineGst,
  calculateGstTotals,
  calculatePaymentBalances,
  calculateExpensePaymentState,
};

