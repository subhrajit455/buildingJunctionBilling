import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import Customer from '../models/Customer';
import Expense from '../models/Expense';
import LedgerEntry from '../models/LedgerEntry';
import Product from '../models/Product';
import Purchase from '../models/Purchase';
import Sale from '../models/Sale';
import Supplier from '../models/Supplier';
import {
  getDashboardAnalytics,
} from '../services/dashboardAnalyticsService';
import {
  getDashboardStats,
  summarizeInventoryHealth,
} from '../controllers/dashboardController';

const TEST_DB_URI =
  process.env.MONGODB_TEST_URI ||
  'mongodb://127.0.0.1:27017/construction_dashboard_test_db?replicaSet=rs0';

describe('Dashboard analytics', () => {
  beforeAll(async () => {
    await mongoose.connect(TEST_DB_URI);
    await Promise.all([
      Customer.createCollection(),
      Expense.createCollection(),
      LedgerEntry.createCollection(),
      Product.createCollection(),
      Purchase.createCollection(),
      Sale.createCollection(),
      Supplier.createCollection(),
    ]);
    await Promise.all([
      Customer.init(),
      Expense.init(),
      LedgerEntry.init(),
      Product.init(),
      Purchase.init(),
      Sale.init(),
      Supplier.init(),
    ]);
  }, 30000);

  afterAll(async () => {
    if (mongoose.connection.db) await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }, 30000);

  beforeEach(async () => {
    await Promise.all([
      Customer.deleteMany({}),
      Expense.deleteMany({}),
      LedgerEntry.deleteMany({}),
      Product.deleteMany({}),
      Purchase.deleteMany({}),
      Sale.deleteMany({}),
      Supplier.deleteMany({}),
    ]);
  });

  it('builds a complete 7-day trend and excludes cancelled purchases and expenses', async () => {
    const date = (day, hour = 12) => new Date(2026, 5, day, hour);
    await Sale.collection.insertMany([
      { invoiceNo: 'INV-1001', date: date(4), grandTotal: 100.25 },
      { invoiceNo: 'INV-1002', date: date(10), grandTotal: 50 },
      { invoiceNo: 'INV-1003', date: date(3, 23), grandTotal: 900 },
    ]);
    await Purchase.collection.insertMany([
      { purchaseNo: 'PUR-1001', date: date(5), grandTotal: 40.12, status: 'active' },
      { purchaseNo: 'PUR-1002', date: date(6), grandTotal: 500, status: 'cancelled' },
    ]);
    await Expense.collection.insertMany([
      { date: date(7), category: 'Other', amount: 15.55, paymentMethod: 'Cash', status: 'active' },
      { date: date(8), category: 'Other', amount: 300, paymentMethod: 'Cash', status: 'cancelled' },
    ]);

    const result = await getDashboardAnalytics('7d', date(10, 15));

    expect(result.granularity).toBe('day');
    expect(result.revenueTrend).toHaveLength(7);
    expect(result.revenueTrend.map(({ period, revenue }) => ({ period, revenue }))).toEqual([
      { period: '2026-06-04', revenue: 100.25 },
      { period: '2026-06-05', revenue: 0 },
      { period: '2026-06-06', revenue: 0 },
      { period: '2026-06-07', revenue: 0 },
      { period: '2026-06-08', revenue: 0 },
      { period: '2026-06-09', revenue: 0 },
      { period: '2026-06-10', revenue: 50 },
    ]);
    expect(result.financialComparison).toEqual([
      { name: 'Sales Revenue', amount: 150.25 },
      { name: 'Purchase Spend', amount: 40.12 },
      { name: 'Other Expenses', amount: 15.55 },
    ]);
  });

  it('uses six monthly buckets for the 6-month range, including months with no sales', async () => {
    await Sale.collection.insertOne({
      invoiceNo: 'INV-2001',
      date: new Date(2026, 0, 15, 12),
      grandTotal: 75.5,
    });

    const result = await getDashboardAnalytics('6m', new Date(2026, 5, 10, 15));

    expect(result.granularity).toBe('month');
    expect(result.revenueTrend.map(({ period }) => period)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
    ]);
    expect(result.revenueTrend[0].revenue).toBe(75.5);
    expect(result.revenueTrend.slice(1).every(({ revenue }) => revenue === 0)).toBe(true);
  });

  it('returns zero-filled data for 30-day and 12-month ranges when there is no activity', async () => {
    const now = new Date(2026, 5, 10, 15);
    const [monthly, yearly] = await Promise.all([
      getDashboardAnalytics('30d', now),
      getDashboardAnalytics('12m', now),
    ]);

    expect(monthly.revenueTrend).toHaveLength(30);
    expect(monthly.revenueTrend.every(({ revenue }) => revenue === 0)).toBe(true);
    expect(yearly.revenueTrend).toHaveLength(12);
    expect(yearly.revenueTrend.every(({ revenue }) => revenue === 0)).toBe(true);
    expect(yearly.financialComparison).toEqual([
      { name: 'Sales Revenue', amount: 0 },
      { name: 'Purchase Spend', amount: 0 },
      { name: 'Other Expenses', amount: 0 },
    ]);
  });

  it('rejects unsupported date ranges', async () => {
    await expect(getDashboardAnalytics('90d')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('separates in-stock, low-stock, and out-of-stock products', () => {
    expect(
      summarizeInventoryHealth([
        { currentStock: 9, minStock: 2 },
        { currentStock: 2, minStock: 2 },
        { currentStock: 0, minStock: 2 },
      ])
    ).toEqual({ inStock: 1, lowStock: 1, outOfStock: 1 });
  });

  it('excludes remaining customer advances from applied collections while preserving existing totals', async () => {
    const [advanceCustomer, owingCustomer] = await Customer.create([
      { name: 'Advance Customer' },
      { name: 'Owing Customer' },
    ]);
    await LedgerEntry.create([
      {
        partyType: 'customer',
        partyId: advanceCustomer._id,
        type: 'credit',
        amount: 25,
        refType: 'payment',
        balanceAfter: -25,
      },
      {
        partyType: 'customer',
        partyId: owingCustomer._id,
        type: 'debit',
        amount: 100,
        refType: 'sale',
        balanceAfter: 100,
      },
      {
        partyType: 'customer',
        partyId: owingCustomer._id,
        type: 'credit',
        amount: 20,
        refType: 'payment',
        balanceAfter: 80,
      },
    ]);
    await Sale.collection.insertOne({
      invoiceNo: 'INV-3001',
      date: new Date(2026, 5, 10, 12),
      grandTotal: 100,
      paidAmount: 0,
      dueAmount: 80,
    });

    const response = {
      statusCode: 0,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };

    await getDashboardStats({}, response, (error) => {
      throw error;
    });

    expect(response.statusCode).toBe(200);
    expect(response.body.data.totalCollected).toBe(45);
    expect(response.body.data.collectedSales).toBe(20);
    expect(response.body.data.totalDue).toBe(80);
  });
});
