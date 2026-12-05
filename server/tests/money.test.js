import { describe, expect, it } from 'vitest';
import {
  calculateGstTotals,
  calculateExpensePaymentState,
  calculatePaymentBalances,
  round,
  sumRounded,
} from '../utils/money';
import { normalizeExpense } from '../services/expenseService';
import {
  round as clientRound,
  sumRounded as clientSumRounded,
  calculateGstTotals as clientCalculateGstTotals,
  calculatePaymentBalances as clientCalculatePaymentBalances,
  calculateExpensePaymentState as clientCalculateExpensePaymentState,
} from '../../client/src/lib/money.js';

describe('shared money rounding', () => {
  it('rounds each line before summing the rounded amounts', () => {
    expect(sumRounded([0.105, 0.105, 1.335])).toBe(1.56);
  });

  it('rounds individual expense amounts to cents', () => {
    expect(round(125.678)).toBe(125.68);
    expect(round(Number.NaN)).toBe(0);
  });

  it('stores the server-calculated expense amount rounded to cents', () => {
    expect(normalizeExpense({ amount: 125.678 }).amount).toBe(125.68);
  });

  it('keeps mirrored client money helpers aligned with server rounding', () => {
    expect(clientRound(125.678)).toBe(125.68);
    expect(clientSumRounded([0.105, 0.105, 1.335])).toBe(1.56);
  });

  it('calculates fixed line discounts and GST before summing rounded lines', () => {
    const expected = {
      subtotal: 205.73,
      cgst: 17.5,
      sgst: 17.49,
      igst: 0,
      totalGst: 34.99,
      grandTotal: 240.72,
    };
    const input = {
      customerState: 'West Bengal',
      businessState: 'West Bengal',
      items: [
        { quantity: 2, rate: 99.99, discount: 10, gstPercent: 18 },
        { quantity: 3, rate: 5.25, discount: 0, gstPercent: 5 },
      ],
    };

    const serverTotals = calculateGstTotals(input);
    const clientTotals = clientCalculateGstTotals(input);

    expect({
      subtotal: serverTotals.subtotal,
      cgst: serverTotals.cgst,
      sgst: serverTotals.sgst,
      igst: serverTotals.igst,
      totalGst: serverTotals.totalGst,
      grandTotal: serverTotals.grandTotal,
    }).toEqual(expected);
    expect(clientTotals).toMatchObject(expected);
    expect(serverTotals.items.map((item) => item.lineTotal)).toEqual([224.18, 16.54]);
  });

  it('applies paid amounts and customer advance using rounded money values', () => {
    const input = { grandTotal: 240.72, paidAmount: 25, customerBalance: -100 };
    const expected = { paidAmount: 25, advanceToApply: 100, balanceDue: 115.72 };

    expect(calculatePaymentBalances(input)).toEqual(expected);
    expect(clientCalculatePaymentBalances(input)).toEqual(expected);
  });

  it('calculates expense balances and due-date status from rounded amounts', () => {
    const input = {
      amount: 128.456,
      paidAmount: 28.456,
      dueDate: '2026-06-09',
      asOf: new Date('2026-06-10T12:00:00.000Z'),
    };
    const expected = {
      amount: 128.46,
      paidAmount: 28.46,
      remainingAmount: 100,
      paymentStatus: 'overdue',
    };

    expect(calculateExpensePaymentState(input)).toEqual(expected);
    expect(clientCalculateExpensePaymentState(input)).toEqual(expected);
    expect(
      calculateExpensePaymentState({
        amount: 128.46,
        paidAmount: 128.46,
        dueDate: '2026-06-01',
        asOf: new Date('2026-06-10T12:00:00.000Z'),
      }).paymentStatus
    ).toBe('paid');
  });
});
