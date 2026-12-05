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
import { createSale, updateSale, getSaleById, deleteSale, attachBillToSale, removeBillAttachment } from '../services/saleService';
import { recordCustomerPayment, getCustomerLedger, calculateCustomerBalance } from '../services/customerService';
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

  it('10. updateSale updates advance/paid amount, line items, and customer ledger without error', async () => {
    await Settings.create({
      businessName: 'Sibham Enterprises',
      gstin: '19DSCPK9203C1ZX',
      state: 'West Bengal',
    });

    const customer = await Customer.create({
      name: 'Ramesh Roy',
      phone: '9832100000',
      state: 'West Bengal',
      openingBalance: 0,
    });

    const product = await Product.create({
      name: 'River Sand',
      baseUnit: 'cft',
      gstRate: 0,
      units: [{ name: 'cft', factor: 1, sellingPrice: 50 }],
      currentStock: 500,
    });

    // Create sale with 0 advance
    const sale = await createSale({
      customerId: customer._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'cft',
          quantity: 100,
          rate: 50,
          gstRate: 0,
        },
      ],
      paidAmount: 0,
      paymentMode: 'Cash',
    });

    expect(sale.grandTotal).toBe(5000);
    expect(sale.paidAmount).toBe(0);
    expect(sale.dueAmount).toBe(5000);

    // Update sale with advance/paid amount of 2,000
    const updatedSale = await updateSale(sale._id.toString(), {
      customerId: customer._id.toString(),
      items: [
        {
          productId: product._id.toString(),
          unit: 'cft',
          quantity: 100,
          rate: 50,
          gstRate: 0,
        },
      ],
      paidAmount: 2000,
      paymentMode: 'Cash',
      notes: 'Updated with advance',
    });

    expect(updatedSale.paidAmount).toBe(2000);
    expect(updatedSale.dueAmount).toBe(3000);
    expect(updatedSale.payments.length).toBe(1);
    expect(updatedSale.payments[0].amount).toBe(2000);

    const ledger = await getCustomerLedger(customer._id.toString());
    // Debit 5000, Credit 2000 => currentBalance 3000
    expect(ledger.customer.currentBalance).toBe(3000);
  });

  it('11. Handles newly and olderly added payments chronologically with correct running balances', async () => {
    // 1. Create customer with opening balance 1000
    const customer = await Customer.create({
      name: 'Chronological Payment Customer',
      phone: '9999988888',
      openingBalance: 1000,
    });

    // 2. Sale 1 on 2026-11-05: 5000 (unpaid)
    await createSale({
      customerId: customer._id.toString(),
      date: '2026-11-05',
      items: [
        {
          productName: 'Cement',
          unit: 'bag',
          quantity: 10,
          rate: 500,
          gstRate: 0,
        },
      ],
      paidAmount: 0,
    });

    // 3. Sale 2 on 2026-11-10: 4000 with 1000 advance
    await createSale({
      customerId: customer._id.toString(),
      date: '2026-11-10',
      items: [
        {
          productName: 'Steel',
          unit: 'kg',
          quantity: 40,
          rate: 100,
          gstRate: 0,
        },
      ],
      paidAmount: 1000,
      paymentMode: 'Cash',
    });

    // 4. Record an OLDERLY (backdated) payment on 2026-11-07 of 2500
    const olderPayResult = await recordCustomerPayment(customer._id.toString(), {
      amount: 2500,
      date: '2026-11-07',
      paymentMode: 'UPI',
      note: 'Older backdated payment',
    });
    expect(olderPayResult.success).toBe(true);

    // 5. Record a NEWLY added payment on 2026-11-12 of 1500
    const newPayResult = await recordCustomerPayment(customer._id.toString(), {
      amount: 1500,
      date: '2026-11-12',
      paymentMode: 'Bank Transfer',
      note: 'Newly added payment',
    });
    expect(newPayResult.success).toBe(true);

    // 6. Fetch chronological ledger entries
    const entries = await LedgerEntry.find({
      partyType: 'customer',
      partyId: customer._id,
    }).sort({ date: 1, createdAt: 1, _id: 1 });

    expect(entries.length).toBe(5);

    // Entry 1: 2026-11-05 Sale 1 Debit 5000 -> balanceAfter 6000 (1000 opening + 5000)
    expect(entries[0].type).toBe('debit');
    expect(entries[0].amount).toBe(5000);
    expect(entries[0].balanceAfter).toBe(6000);

    // Entry 2: 2026-11-07 Older Payment Credit 2500 -> balanceAfter 3500 (6000 - 2500)
    expect(entries[1].type).toBe('credit');
    expect(entries[1].amount).toBe(2500);
    expect(entries[1].balanceAfter).toBe(3500);

    // Entry 3: 2026-11-10 Sale 2 Debit 4000 -> balanceAfter 7500 (3500 + 4000)
    expect(entries[2].type).toBe('debit');
    expect(entries[2].amount).toBe(4000);
    expect(entries[2].balanceAfter).toBe(7500);

    // Entry 4: 2026-11-10 Sale 2 Advance Credit 1000 -> balanceAfter 6500 (7500 - 1000)
    expect(entries[3].type).toBe('credit');
    expect(entries[3].amount).toBe(1000);
    expect(entries[3].balanceAfter).toBe(6500);

    // Entry 5: 2026-11-12 Newly Added Payment Credit 1500 -> balanceAfter 5000 (6500 - 1500)
    expect(entries[4].type).toBe('credit');
    expect(entries[4].amount).toBe(1500);
    expect(entries[4].balanceAfter).toBe(5000);

    // Check customer final balance
    const finalBalance = await calculateCustomerBalance(customer._id.toString());
    expect(finalBalance).toBe(5000);
  });

  it('12. Multiple invoices created on the same day with advances maintain strict sequential transaction flow', async () => {
    const customer = await Customer.create({
      name: 'Sequential Flow Customer',
      phone: '8888877777',
      openingBalance: 0,
    });

    const todayDate = new Date().toISOString().split('T')[0];

    // Invoice 1 created with advance 2000
    const sale1 = await createSale({
      customerId: customer._id.toString(),
      date: todayDate,
      items: [
        {
          productName: 'Cement Bags',
          unit: 'bag',
          quantity: 10,
          rate: 500,
          gstRate: 0,
        },
      ],
      paidAmount: 2000,
      paymentMode: 'Cash',
    });

    // Small delay to simulate sequential creation
    await new Promise((r) => setTimeout(r, 20));

    // Invoice 2 created with advance 1000
    const sale2 = await createSale({
      customerId: customer._id.toString(),
      date: todayDate,
      items: [
        {
          productName: 'TMT Steel Bars',
          unit: 'kg',
          quantity: 30,
          rate: 100,
          gstRate: 0,
        },
      ],
      paidAmount: 1000,
      paymentMode: 'Cash',
    });

    // Fetch ledger in default sequential flow (asc)
    const ledger = await getCustomerLedger(customer._id.toString(), { sort: 'asc' });
    const entries = ledger.entries;

    expect(entries.length).toBe(4);

    // 1st entry: Invoice 1 Debit (5000) -> balanceAfter 5000
    expect(entries[0].type).toBe('debit');
    expect(entries[0].amount).toBe(5000);
    expect(entries[0].refId.toString()).toBe(sale1._id.toString());
    expect(entries[0].balanceAfter).toBe(5000);

    // 2nd entry: Invoice 1 Advance (2000) -> balanceAfter 3000
    expect(entries[1].type).toBe('credit');
    expect(entries[1].amount).toBe(2000);
    expect(entries[1].refId.toString()).toBe(sale1._id.toString());
    expect(entries[1].balanceAfter).toBe(3000);

    // 3rd entry: Invoice 2 Debit (3000) -> balanceAfter 6000
    expect(entries[2].type).toBe('debit');
    expect(entries[2].amount).toBe(3000);
    expect(entries[2].refId.toString()).toBe(sale2._id.toString());
    expect(entries[2].balanceAfter).toBe(6000);

    // 4th entry: Invoice 2 Advance (1000) -> balanceAfter 5000
    expect(entries[3].type).toBe('credit');
    expect(entries[3].amount).toBe(1000);
    expect(entries[3].refId.toString()).toBe(sale2._id.toString());
    expect(entries[3].balanceAfter).toBe(5000);

    expect(ledger.customer.currentBalance).toBe(5000);
  });

  it('13. Past bill supports optional bill attachment on creation, and attach/remove later', async () => {
    const customer = await Customer.create({
      name: 'Attachment Test Customer',
      phone: '7777766666',
    });

    // 1. Create a past bill with an attachment
    const sale = await createSale({
      customerId: customer._id.toString(),
      isHistorical: true,
      items: [
        {
          productName: 'Old Bricks',
          unit: 'pcs',
          quantity: 1000,
          rate: 10,
          gstRate: 0,
        },
      ],
      billAttachment: {
        fileId: 'vais_file_123',
        fileName: 'old_bill.pdf',
        fileUrl: 'https://apibucket.vais.co.in/uploads/old_bill.pdf',
        fileType: 'document',
        mimeType: 'application/pdf',
        size: 102400,
      },
    });

    expect(sale.isHistorical).toBe(true);
    expect(sale.billAttachment).toBeDefined();
    expect(sale.billAttachment.fileId).toBe('vais_file_123');
    expect(sale.billAttachment.fileName).toBe('old_bill.pdf');
    expect(sale.billAttachment.fileUrl).toBe('https://apibucket.vais.co.in/uploads/old_bill.pdf');

    // 2. Remove attachment later
    const withoutAttachment = await removeBillAttachment(sale._id.toString());
    expect(withoutAttachment.billAttachment.fileId).toBe('');
    expect(withoutAttachment.billAttachment.fileUrl).toBe('');

    // 3. Attach new bill later
    const reAttached = await attachBillToSale(sale._id.toString(), {
      fileId: 'vais_file_456',
      fileName: 'scanned_receipt.jpg',
      fileUrl: 'https://apibucket.vais.co.in/uploads/scanned_receipt.jpg',
      fileType: 'image',
      mimeType: 'image/jpeg',
      size: 204800,
    });

    expect(reAttached.billAttachment.fileId).toBe('vais_file_456');
    expect(reAttached.billAttachment.fileName).toBe('scanned_receipt.jpg');
    expect(reAttached.billAttachment.fileType).toBe('image');
  });

  it('deducts stock and captures average cost only in STOCK mode', async () => {
    const product = await Product.create({
      name: 'Stock Mode Test Product',
      baseUnit: 'bag',
      gstRate: 0,
      units: [{ name: 'bag', factor: 1, sellingPrice: 100 }],
      currentStock: 10,
      avgCost: 42.5,
    });
    const customer = await Customer.create({ name: 'Stock Mode Customer' });

    const stockSale = await createSale({
      customerId: customer._id.toString(),
      stockMode: 'STOCK',
      items: [{ productId: product._id.toString(), unit: 'bag', quantity: 2, rate: 100 }],
    });
    expect((await Product.findById(product._id)).currentStock).toBe(8);
    expect(stockSale.stockMode).toBe('STOCK');
    expect(stockSale.items[0].costAtSale).toBe(42.5);
    expect(stockSale.items[0].costKnown).toBe(true);

    const noStockSale = await createSale({
      customerId: customer._id.toString(),
      stockMode: 'NO_STOCK',
      items: [
        {
          productId: product._id.toString(),
          description: 'Special order',
          unit: 'bag',
          quantity: 20,
          rate: 100,
          costRate: 60,
        },
      ],
    });
    expect((await Product.findById(product._id)).currentStock).toBe(8);
    expect(await StockMovement.countDocuments({ refType: 'sale' })).toBe(1);
    expect(noStockSale.items[0].costAtSale).toBe(60);
    expect(noStockSale.items[0].costKnown).toBe(true);
  });

  it('rejects insufficient STOCK-mode quantities without persisting changes', async () => {
    const product = await Product.create({
      name: 'Insufficient Stock Test Product',
      baseUnit: 'pcs',
      gstRate: 0,
      units: [{ name: 'pcs', factor: 1, sellingPrice: 10 }],
      currentStock: 1,
    });
    const customer = await Customer.create({ name: 'Insufficient Stock Customer' });

    await expect(
      createSale({
        customerId: customer._id.toString(),
        stockMode: 'STOCK',
        items: [
          { productId: product._id.toString(), unit: 'pcs', quantity: 2, rate: 10 },
        ],
      })
    ).rejects.toThrow(/Insufficient stock/);

    expect((await Product.findById(product._id)).currentStock).toBe(1);
    expect(await Sale.countDocuments()).toBe(0);
    expect(await StockMovement.countDocuments()).toBe(0);
    expect(await LedgerEntry.countDocuments()).toBe(0);
  });

  it('cancels ledger entries in both modes but restores stock only for STOCK invoices', async () => {
    const product = await Product.create({
      name: 'Cancel Mode Test Product',
      baseUnit: 'pcs',
      gstRate: 0,
      units: [{ name: 'pcs', factor: 1, sellingPrice: 10 }],
      currentStock: 10,
    });
    const customer = await Customer.create({ name: 'Cancel Mode Customer' });
    const stockSale = await createSale({
      customerId: customer._id.toString(),
      stockMode: 'STOCK',
      items: [{ productId: product._id.toString(), unit: 'pcs', quantity: 3, rate: 10 }],
    });
    const noStockSale = await createSale({
      customerId: customer._id.toString(),
      stockMode: 'NO_STOCK',
      items: [
        { productId: product._id.toString(), unit: 'pcs', quantity: 3, rate: 10 },
      ],
    });

    await deleteSale(noStockSale._id.toString());
    expect((await Product.findById(product._id)).currentStock).toBe(7);
    expect(await LedgerEntry.countDocuments({ refId: noStockSale._id })).toBe(0);

    await deleteSale(stockSale._id.toString());
    expect((await Product.findById(product._id)).currentStock).toBe(10);
    expect(await LedgerEntry.countDocuments({ refId: stockSale._id })).toBe(0);
    expect(await StockMovement.countDocuments({ type: 'sale_cancel' })).toBe(1);
    expect(await calculateCustomerBalance(customer._id.toString())).toBe(0);
  });

  it('records debit and paid-credit ledger balances for both invoice modes', async () => {
    const product = await Product.create({
      name: 'Ledger Mode Test Product',
      baseUnit: 'pcs',
      gstRate: 0,
      units: [{ name: 'pcs', factor: 1, sellingPrice: 100 }],
      currentStock: 10,
    });
    const customer = await Customer.create({ name: 'Ledger Mode Customer' });
    const stockSale = await createSale({
      customerId: customer._id.toString(),
      stockMode: 'STOCK',
      paidAmount: 25,
      items: [{ productId: product._id.toString(), unit: 'pcs', quantity: 2, rate: 100 }],
    });
    const noStockSale = await createSale({
      customerId: customer._id.toString(),
      stockMode: 'NO_STOCK',
      paidAmount: 50,
      items: [{ productName: 'Custom service', unit: 'unit', quantity: 3, rate: 50 }],
    });

    const entries = await LedgerEntry.find({ partyId: customer._id }).sort({ date: 1, createdAt: 1 });
    expect(entries.map((entry) => [entry.type, entry.amount])).toEqual([
      ['debit', 200],
      ['credit', 25],
      ['debit', 150],
      ['credit', 50],
    ]);
    expect(await calculateCustomerBalance(customer._id.toString())).toBe(275);
    expect(stockSale.dueAmount).toBe(175);
    expect(noStockSale.dueAmount).toBe(100);
    expect(noStockSale.items[0].costAtSale).toBeNull();
    expect(noStockSale.items[0].costKnown).toBe(false);
  });

  it('updates stock only when the edited invoice mode is STOCK', async () => {
    const product = await Product.create({
      name: 'Updated Mode Test Product',
      baseUnit: 'pcs',
      gstRate: 0,
      units: [{ name: 'pcs', factor: 1, sellingPrice: 10 }],
      currentStock: 10,
    });
    const customer = await Customer.create({ name: 'Updated Mode Customer' });
    const sale = await createSale({
      customerId: customer._id.toString(),
      stockMode: 'STOCK',
      items: [{ productId: product._id.toString(), unit: 'pcs', quantity: 2, rate: 10 }],
    });
    expect((await Product.findById(product._id)).currentStock).toBe(8);

    await updateSale(sale._id.toString(), {
      customerId: customer._id.toString(),
      stockMode: 'NO_STOCK',
      items: [{ description: 'Installation', unit: 'unit', quantity: 1, rate: 20 }],
      paidAmount: 0,
    });
    expect((await Product.findById(product._id)).currentStock).toBe(10);
    expect(await StockMovement.countDocuments({ refType: 'sale' })).toBe(0);

    await updateSale(sale._id.toString(), {
      customerId: customer._id.toString(),
      stockMode: 'STOCK',
      items: [{ productId: product._id.toString(), unit: 'pcs', quantity: 3, rate: 10 }],
      paidAmount: 0,
    });
    expect((await Product.findById(product._id)).currentStock).toBe(7);
    expect(await StockMovement.countDocuments({ refType: 'sale' })).toBe(1);
  });
});
