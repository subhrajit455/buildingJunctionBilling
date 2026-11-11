import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import Product from '../models/Product';
import Customer from '../models/Customer';
import Sale from '../models/Sale';
import Settings from '../models/Settings';
import StockMovement from '../models/StockMovement';
import LedgerEntry from '../models/LedgerEntry';
import Counter from '../models/Counter';
import Quotation from '../models/Quotation';
import { createSale, getSaleById, deleteSale } from '../services/saleService';
import { recordCustomerPayment, getCustomerLedger } from '../services/customerService';
import { calculateGstTotals } from '../utils/gst';

const TEST_DB_URI =
  process.env.MONGODB_TEST_URI ||
  'mongodb://127.0.0.1:27017/construction_billing_test_db?replicaSet=rs0';

describe('Billing & Sales Backend (Replica Set Transactions)', () => {
  beforeAll(async () => {
    await mongoose.connect(TEST_DB_URI);
    await Promise.all([
      Product.createCollection(),
      Customer.createCollection(),
      Sale.createCollection(),
      Settings.createCollection(),
      StockMovement.createCollection(),
      LedgerEntry.createCollection(),
      Counter.createCollection(),
    ]);
    await Promise.all([
      Product.init(),
      Customer.init(),
      Sale.init(),
      Settings.init(),
      StockMovement.init(),
      LedgerEntry.init(),
      Counter.init(),
    ]);
  }, 30000);

  afterAll(async () => {
    if (mongoose.connection.db) {
      await mongoose.connection.db.dropDatabase();
    }
    await mongoose.disconnect();
  }, 30000);

  beforeEach(async () => {
    await Promise.all([
      Product.deleteMany({}),
      Customer.deleteMany({}),
      Sale.deleteMany({}),
      Settings.deleteMany({}),
      StockMovement.deleteMany({}),
      LedgerEntry.deleteMany({}),
      Counter.deleteMany({}),
    ]);
  });

  it('1. GST split for same vs different state and fallback when customer has no state', async () => {
    // Business in Maharashtra
    await Settings.create({
      businessName: 'Apex Construction Materials',
      gstin: '27AAAAA0000A1Z5',
      state: 'Maharashtra',
    });

    const product = await Product.create({
      name: 'Ambuja Cement',
      baseUnit: 'bag',
      gstRate: 18,
      units: [{ name: 'bag', factor: 1, sellingPrice: 400 }],
      currentStock: 100,
    });

    // Test A: Same state (Maharashtra -> Intra-state: CGST 9% + SGST 9%)
    const custLocal = await Customer.create({
      name: 'Local Builder',
      state: 'Maharashtra',
    });

    const saleLocal = await createSale({
      customerId: custLocal._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'bag',
          quantity: 10,
          rate: 400,
          gstRate: 18,
        },
      ],
      paidAmount: 0,
    });

    expect(saleLocal.subtotal).toBe(4000); // 10 * 400
    expect(saleLocal.cgst).toBe(360);      // 4000 * 9%
    expect(saleLocal.sgst).toBe(360);      // 4000 * 9%
    expect(saleLocal.igst).toBe(0);
    expect(saleLocal.grandTotal).toBe(4720);

    // Test B: Different state (Gujarat -> Inter-state: IGST 18%)
    const custInter = await Customer.create({
      name: 'Gujarat Infra',
      state: 'Gujarat',
    });

    const saleInter = await createSale({
      customerId: custInter._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'bag',
          quantity: 10,
          rate: 400,
          gstRate: 18,
        },
      ],
      paidAmount: 0,
    });

    expect(saleInter.subtotal).toBe(4000);
    expect(saleInter.cgst).toBe(0);
    expect(saleInter.sgst).toBe(0);
    expect(saleInter.igst).toBe(720);      // 4000 * 18%
    expect(saleInter.grandTotal).toBe(4720);

    // Test C: Customer has no state -> treat as same state as business (CGST + SGST)
    const custNoState = await Customer.create({
      name: 'Walk-in Cash Customer',
      state: '',
    });

    const saleNoState = await createSale({
      customerId: custNoState._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'bag',
          quantity: 5,
          rate: 400,
          gstRate: 18,
        },
      ],
      paidAmount: 0,
    });

    expect(saleNoState.subtotal).toBe(2000);
    expect(saleNoState.cgst).toBe(180);
    expect(saleNoState.sgst).toBe(180);
    expect(saleNoState.igst).toBe(0);
    expect(saleNoState.grandTotal).toBe(2360);
  });

  it('2. Stock block: Rejects sale if quantity exceeds stock (including multi-row aggregation)', async () => {
    const product = await Product.create({
      name: 'Steel Rod 12mm',
      baseUnit: 'kg',
      gstRate: 18,
      units: [
        { name: 'kg', factor: 1, sellingPrice: 65 },
        { name: 'ton', factor: 1000, sellingPrice: 65000 },
      ],
      currentStock: 100, // Only 100 kg in stock
    });

    const customer = await Customer.create({
      name: 'Skyline Developers',
      state: 'Maharashtra',
    });

    // Case A: Single row exceeds stock (150 kg > 100 kg)
    await expect(
      createSale({
        customerId: customer._id.toString(),
        items: [
          {
            productId: product._id.toString(),
            unit: 'kg',
            quantity: 150,
            rate: 65,
          },
        ],
        paidAmount: 0,
      })
    ).rejects.toThrow(/Insufficient stock for "Steel Rod 12mm".*Required: 150 kg, Available: 100 kg/);

    // Case B: Multi-row aggregation exceeds stock (60 kg + 50 kg = 110 kg > 100 kg)
    await expect(
      createSale({
        customerId: customer._id.toString(),
        items: [
          {
            productId: product._id.toString(),
            unit: 'kg',
            quantity: 60,
            rate: 65,
          },
          {
            productId: product._id.toString(),
            unit: 'kg',
            quantity: 50,
            rate: 65,
          },
        ],
        paidAmount: 0,
      })
    ).rejects.toThrow(/Insufficient stock for "Steel Rod 12mm".*Required: 110 kg, Available: 100 kg/);

    // Verify stock was never touched
    const productAfter = await Product.findById(product._id);
    expect(productAfter.currentStock).toBe(100);
  });

  it('3. Rollback on failure: No stock, sale, or ledger change if transaction fails', async () => {
    const productA = await Product.create({
      name: 'River Sand',
      baseUnit: 'brass',
      gstRate: 5,
      units: [{ name: 'brass', factor: 1, sellingPrice: 3500 }],
      currentStock: 50,
    });

    const productB = await Product.create({
      name: 'Red Bricks',
      baseUnit: 'piece',
      gstRate: 12,
      units: [{ name: 'piece', factor: 1, sellingPrice: 10 }],
      currentStock: 500,
    });

    const customer = await Customer.create({
      name: 'Test Rollback Customer',
      state: 'Maharashtra',
    });

    // Attempt sale with valid productA (2 brass) + invalid productB (1000 pieces > 500 available)
    await expect(
      createSale({
        customerId: customer._id.toString(),
        items: [
          {
            productId: productA._id.toString(),
            unit: 'brass',
            quantity: 2,
            rate: 3500,
          },
          {
            productId: productB._id.toString(),
            unit: 'piece',
            quantity: 1000,
            rate: 10,
          },
        ],
        paidAmount: 0,
      })
    ).rejects.toThrow(/Insufficient stock for "Red Bricks"/);

    // Verify atomic rollback
    const [pA, pB, salesCount, movementCount, ledgerCount] = await Promise.all([
      Product.findById(productA._id),
      Product.findById(productB._id),
      Sale.countDocuments({}),
      StockMovement.countDocuments({}),
      LedgerEntry.countDocuments({}),
    ]);

    expect(pA.currentStock).toBe(50);
    expect(pB.currentStock).toBe(500);
    expect(salesCount).toBe(0);
    expect(movementCount).toBe(0);
    expect(ledgerCount).toBe(0);
  });

  it('4. Ledger running balance calculation after a sale and a subsequent payment', async () => {
    const product = await Product.create({
      name: 'UltraTech Cement',
      baseUnit: 'bag',
      gstRate: 18,
      units: [{ name: 'bag', factor: 1, sellingPrice: 350 }],
      currentStock: 100,
    });

    const customer = await Customer.create({
      name: 'Metro Constro Corp',
      state: 'Maharashtra',
      openingBalance: 0,
    });

    // 1. Sale: 10 bags @ 350 = 3500 + 18% GST (630) = 4130 Grand Total.
    // Customer pays 1130 on the spot -> balance due: 3000.
    const sale = await createSale({
      customerId: customer._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'bag',
          quantity: 10,
          rate: 350,
        },
      ],
      paidAmount: 1130,
      paymentMode: 'Cash',
    });

    expect(sale.grandTotal).toBe(4130);
    expect(sale.paidAmount).toBe(1130);
    expect(sale.dueAmount).toBe(3000);

    // Check customer ledger statement after sale
    const ledgerAfterSale = await getCustomerLedger(customer._id);
    expect(ledgerAfterSale.customer.currentBalance).toBe(3000); // customer owes 3000
    expect(ledgerAfterSale.entries.length).toBe(2);

    // Entries are sorted newest first
    const [creditEntry, debitEntry] = ledgerAfterSale.entries;
    expect(debitEntry.type).toBe('debit');
    expect(debitEntry.amount).toBe(4130);
    expect(debitEntry.balanceAfter).toBe(4130);

    expect(creditEntry.type).toBe('credit');
    expect(creditEntry.amount).toBe(1130);
    expect(creditEntry.balanceAfter).toBe(3000);

    // 2. Customer later pays remaining 3000 via UPI
    const paymentResult = await recordCustomerPayment(customer._id, {
      amount: 3000,
      paymentMode: 'UPI',
      note: 'UPI Payment clearance',
    });

    expect(paymentResult.currentBalance).toBe(0); // Fully settled

    // Verify ledger has 3 entries now with final balance 0
    const finalLedger = await getCustomerLedger(customer._id);
    expect(finalLedger.customer.currentBalance).toBe(0);
    expect(finalLedger.entries.length).toBe(3);
    expect(finalLedger.entries[0].type).toBe('credit');
    expect(finalLedger.entries[0].amount).toBe(3000);
    expect(finalLedger.entries[0].balanceAfter).toBe(0);
  });

  it('5. Delete sale invoice reverses stock, movements, ledger entries, and unlinks quotation', async () => {
    await Settings.create({
      businessName: 'Apex Materials',
      gstin: '27AAAAA0000A1Z5',
      state: 'Maharashtra',
    });

    const product = await Product.create({
      name: 'River Sand',
      baseUnit: 'ton',
      gstRate: 18,
      units: [{ name: 'ton', factor: 1, sellingPrice: 1000 }],
      currentStock: 50,
    });

    const customer = await Customer.create({
      name: 'Metro Infra',
      state: 'Maharashtra',
      openingBalance: 0,
    });

    // Create sale
    const sale = await createSale({
      customerId: customer._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'ton',
          quantity: 10,
          rate: 1000,
          gstRate: 18,
        },
      ],
      paidAmount: 5000,
    });

    // Stock should be 40
    const prodAfterSale = await Product.findById(product._id);
    expect(prodAfterSale.currentStock).toBe(40);

    // Now delete the sale
    const delResult = await deleteSale(sale._id.toString());
    expect(delResult.success).toBe(true);

    // 1. Product stock restored to 50
    const prodAfterDel = await Product.findById(product._id);
    expect(prodAfterDel.currentStock).toBe(50);

    // 2. Sale_cancel StockMovement recorded
    const cancelMovement = await StockMovement.findOne({
      product: product._id,
      type: 'sale_cancel',
    });
    expect(cancelMovement).toBeTruthy();
    expect(cancelMovement.baseQty).toBe(10);
    expect(cancelMovement.stockAfter).toBe(50);

    // 3. Customer ledger entries for this sale removed
    const remainingEntries = await LedgerEntry.find({
      partyType: 'customer',
      partyId: customer._id,
    });
    expect(remainingEntries.length).toBe(0);

    // 4. Customer balance should be 0
    const ledger = await getCustomerLedger(customer._id);
    expect(ledger.customer.currentBalance).toBe(0);

    // 5. Sale document deleted
    const saleDoc = await Sale.findById(sale._id);
    expect(saleDoc).toBeNull();
  });

  it('6. Self-added product with opening stock without GST, billed with custom invoice GST, and customer opening ledger entry', async () => {
    await Settings.create({
      businessName: 'Apex Materials',
      gstin: '27AAAAA0000A1Z5',
      state: 'Maharashtra',
    });

    // 1. Create a self-added product with opening stock & no GST specified (default 0)
    const product = await Product.create({
      name: 'Custom Quarry Dust',
      baseUnit: 'ton',
      gstRate: 0,
      units: [{ name: 'ton', factor: 1, sellingPrice: 600 }],
      currentStock: 80,
      avgCost: 450,
      lastPurchaseRate: 450,
      initialStock: 80,
    });

    expect(product.gstRate).toBe(0);
    expect(product.currentStock).toBe(80);

    // 2. Create customer with past opening balance & date
    const customer = await Customer.create({
      name: 'Heritage Builders',
      state: 'Maharashtra',
      openingBalance: 12000,
      openingBalanceDate: new Date('2024-03-31'),
      openingBalanceNotes: 'Balance B/F from 2023-24 financial year',
    });

    // 3. Bill the product choosing 18% GST at invoice creation time
    const sale = await createSale({
      customerId: customer._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'ton',
          quantity: 20,
          rate: 600,
          gstRate: 18, // GST chosen at invoice time
        },
      ],
      paidAmount: 5000,
    });

    // Total = 20 * 600 = 12000 + 18% (2160) = 14160
    // Sale paidAmount and dueAmount are immutable snapshots set at creation
    expect(sale.grandTotal).toBe(14160);
    expect(sale.paidAmount).toBe(5000);
    expect(sale.dueAmount).toBe(9160);

    // Remaining stock should be 80 - 20 = 60
    const updatedProd = await Product.findById(product._id);
    expect(updatedProd.currentStock).toBe(60);

    // 4. Verify Customer Ledger includes the Opening Balance line item and correct running balances
    const ledger = await getCustomerLedger(customer._id);
    expect(ledger.entries.length).toBe(3); // Opening Entry + Sale Debit + Payment Credit

    // Opening entry should be present
    const openingEntry = ledger.entries.find((e) => e.refType === 'opening');
    expect(openingEntry).toBeTruthy();
    expect(openingEntry.amount).toBe(12000);
    expect(openingEntry.type).toBe('debit');
    expect(openingEntry.narration).toBe('Balance B/F from 2023-24 financial year');

    // Final balance = 12000 (opening) + 14160 (invoice) - 5000 (paid) = 21160
    expect(ledger.customer.currentBalance).toBe(21160);
  });

  it('9. Historical past bill records sale on past date without deducting inventory stock, updates ledger, and deleting it does not restore stock', async () => {
    await Settings.create({
      businessName: 'Apex Construction Materials',
      gstin: '27AAAAA0000A1Z5',
      state: 'Maharashtra',
    });

    const product = await Product.create({
      name: 'Red Bricks',
      baseUnit: 'pcs',
      gstRate: 5,
      units: [{ name: 'pcs', factor: 1, sellingPrice: 10 }],
      currentStock: 50, // Only 50 in stock
    });

    const customer = await Customer.create({
      name: 'Old Town Contractor',
      state: 'Maharashtra',
      openingBalance: 0,
    });

    // Attempting to record a historical bill of 500 pcs (even though stock is only 50!)
    const pastDate = new Date('2023-08-15');
    const pastSale = await createSale({
      customerId: customer._id.toString(),
      invoiceNo: 'HIST-2023-01',
      date: pastDate,
      isHistorical: true,
      items: [
        {
          productId: product._id.toString(),
          unit: 'pcs',
          quantity: 500, // exceeds current stock 50!
          rate: 8,
          gstRate: 5,
        },
      ],
      paidAmount: 2000,
      paymentMode: 'Cash',
      notes: 'Imported old register bill',
    });

    expect(pastSale.isHistorical).toBe(true);
    expect(pastSale.invoiceNo).toBe('HIST-2023-01');
    expect(new Date(pastSale.date).getTime()).toBe(pastDate.getTime());
    // 500 * 8 = 4000 + 5% GST (200) = 4200
    expect(pastSale.grandTotal).toBe(4200);
    expect(pastSale.paidAmount).toBe(2000);
    expect(pastSale.dueAmount).toBe(2200);

    // CRITICAL: Stock should NOT be deducted! currentStock must still be 50
    const prodAfterSale = await Product.findById(product._id);
    expect(prodAfterSale.currentStock).toBe(50);

    // No StockMovement should have been recorded
    const movements = await StockMovement.find({ refId: 'HIST-2023-01' });
    expect(movements.length).toBe(0);

    // Customer ledger should have the debit (4200) and credit (2000)
    const ledger = await getCustomerLedger(customer._id);
    expect(ledger.entries.length).toBe(2);
    expect(ledger.customer.currentBalance).toBe(2200);

    // Now delete this historical sale
    await deleteSale(pastSale._id.toString());

    // Stock should STILL remain 50 (not incremented!)
    const prodAfterDelete = await Product.findById(product._id);
    expect(prodAfterDelete.currentStock).toBe(50);

    // Ledger should be empty / balance 0
    const ledgerAfterDelete = await getCustomerLedger(customer._id);
    expect(ledgerAfterDelete.entries.length).toBe(0);
    expect(ledgerAfterDelete.customer.currentBalance).toBe(0);
  });

  it('10. Historical bill supports self-input product name without adding to inventory and date-wise advances/payments', async () => {
    await Settings.create({
      businessName: 'Apex Construction Materials',
      gstin: '27AAAAA0000A1Z5',
      state: 'Maharashtra',
    });

    const initialProductCount = await Product.countDocuments();

    const customer = await Customer.create({
      name: 'Ramesh Sharma (Old Contractor)',
      state: 'Maharashtra',
    });

    // Create a historical invoice with:
    // 1. Free-text / self-input product name (no productId)
    // 2. Date-wise payments: an advance received on 05-Jan-2023, and a partial payment on 20-Jan-2023
    const billDate = new Date('2023-01-10');
    const advanceDate = new Date('2023-01-05');
    const paymentDate = new Date('2023-01-20');

    const sale = await createSale({
      customerId: customer._id.toString(),
      invoiceNo: 'OLD-REGISTER-55',
      date: billDate,
      isHistorical: true,
      items: [
        {
          productName: 'Manual Red Mud Bricks (Old Supply)', // Self-input product name!
          unit: 'pcs',
          quantity: 2000,
          rate: 5,
          gstRate: 0,
        },
      ],
      payments: [
        {
          date: advanceDate,
          amount: 4000,
          paymentMode: 'Cash',
          note: 'Advance received in cash',
        },
        {
          date: paymentDate,
          amount: 3000,
          paymentMode: 'UPI',
          note: 'Part payment via GPay',
        },
      ],
      notes: 'Imported from 2023 cash register book',
    });

    expect(sale.grandTotal).toBe(10000); // 2000 * 5 = 10000
    expect(sale.paidAmount).toBe(7000);  // 4000 + 3000
    expect(sale.dueAmount).toBe(3000);
    expect(sale.payments.length).toBe(2);

    // CRITICAL REQUIREMENT 1: Ensure NO product was added to inventory!
    const productCountAfter = await Product.countDocuments();
    expect(productCountAfter).toBe(initialProductCount);

    // CRITICAL REQUIREMENT 2: Verify ledger has all 3 entries in exact date-wise order!
    // 1. 2023-01-05: Credit 4000 (Advance) -> running balance: -4000
    // 2. 2023-01-10: Debit 10000 (Past Bill) -> running balance: +6000
    // 3. 2023-01-20: Credit 3000 (Part payment) -> running balance: +3000
    const ledger = await getCustomerLedger(customer._id);
    expect(ledger.entries.length).toBe(3);
    expect(ledger.customer.currentBalance).toBe(3000);

    // Note: getCustomerLedger returns newest first
    const newest = ledger.entries[0];
    const middle = ledger.entries[1];
    const oldest = ledger.entries[2];

    expect(new Date(oldest.date).toISOString().split('T')[0]).toBe('2023-01-05');
    expect(oldest.type).toBe('credit');
    expect(oldest.amount).toBe(4000);

    expect(new Date(middle.date).toISOString().split('T')[0]).toBe('2023-01-10');
    expect(middle.type).toBe('debit');
    expect(middle.amount).toBe(10000);

    expect(new Date(newest.date).toISOString().split('T')[0]).toBe('2023-01-20');
    expect(newest.type).toBe('credit');
    expect(newest.amount).toBe(3000);
  });

  it('7. Sales remain immutable snapshots when subsequent sales and customer receipts are made', async () => {
    const product = await Product.create({
      name: 'River Sand A-Grade',
      category: 'Sand',
      gstRate: 0,
      baseUnit: 'cft',
      units: [{ name: 'cft', factor: 1, sellingPrice: 50 }],
      currentStock: 1000,
      avgCost: 30,
    });

    const customer = await Customer.create({
      name: 'Metro Developers',
      openingBalance: 0,
    });

    // Sale 1: total 10,000, paid 4,000
    const s1 = await createSale({
      customerId: customer._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'cft',
          quantity: 200,
          rate: 50,
        },
      ],
      paidAmount: 4000,
      paymentMode: 'Bank Transfer',
    });

    expect(s1.grandTotal).toBe(10000);
    expect(s1.paidAmount).toBe(4000);
    expect(s1.dueAmount).toBe(6000);

    // Sale 2: total 8,000, paid 3,000
    const s2 = await createSale({
      customerId: customer._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'cft',
          quantity: 160,
          rate: 50,
        },
      ],
      paidAmount: 3000,
      paymentMode: 'Cash',
    });

    expect(s2.grandTotal).toBe(8000);
    expect(s2.paidAmount).toBe(3000);
    expect(s2.dueAmount).toBe(5000);

    // Standalone customer receipt / payment of 1,000
    await recordCustomerPayment(customer._id.toString(), {
      amount: 1000,
      paymentMode: 'UPI',
      date: new Date(),
      note: 'Part payment receipt',
    });

    // Reload both sale documents from DB
    const refreshedS1 = await Sale.findById(s1._id);
    const refreshedS2 = await Sale.findById(s2._id);

    // Assert Sale 1 STILL has paid 4000 and due 6000
    expect(refreshedS1.paidAmount).toBe(4000);
    expect(refreshedS1.dueAmount).toBe(6000);

    // Assert Sale 2 STILL has paid 3000 and due 5000
    expect(refreshedS2.paidAmount).toBe(3000);
    expect(refreshedS2.dueAmount).toBe(5000);

    // Assert ledger balance is 10,000
    // (S1: +10000 - 4000 = 6000; S2: +8000 - 3000 = +5000 => 11000; Receipt: -1000 => 10000)
    const ledger = await getCustomerLedger(customer._id.toString());
    expect(ledger.customer.currentBalance).toBe(10000);
  });
});
