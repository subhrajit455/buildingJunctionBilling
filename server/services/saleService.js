const mongoose = require('mongoose');
const Sale = require('../models/Sale');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const Quotation = require('../models/Quotation');
const Settings = require('../models/Settings');
const StockMovement = require('../models/StockMovement');
const LedgerEntry = require('../models/LedgerEntry');
const { generateInvoiceNo } = require('../utils/counter');
const { calculateGstTotals, round, roundBaseQty, sumRounded } = require('../utils/money');
const { parseTransactionDate } = require('../utils/date');
const { deleteFromVaisBucket } = require('./vaisBucketService');
const customerService = require('./customerService');

const escapeRegex = (text) => text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
const getStockMode = (mode) => (mode === 'NO_STOCK' ? 'NO_STOCK' : 'STOCK');

const serializeSale = (sale) => {
  if (!sale) return sale;
  return {
    ...sale,
    stockMode: getStockMode(sale.stockMode),
    items: (sale.items || []).map((item) => ({
      ...item,
      productId: item.productId || item.product || null,
      description: item.description || item.productName || '',
      qty: item.qty ?? item.quantity,
      discount: item.discount ?? 0,
      gstPercent: item.gstPercent ?? item.gstRate ?? 0,
      lineTotal: item.lineTotal ?? item.amount,
      costAtSale: item.costAtSale ?? null,
      costKnown: item.costKnown ?? false,
    })),
  };
};

const toSaleItemDocument = (item) => ({
  product: item.product || null,
  productId: item.product || null,
  productName: item.productName,
  description: item.description || item.productName,
  hsn: item.hsn || '',
  unit: item.unit,
  factor: item.factor,
  quantity: item.quantity,
  qty: item.quantity,
  rate: round(item.rate),
  discount: item.discount,
  baseQty: item.baseQty,
  gstRate: item.gstRate,
  gstPercent: item.gstRate,
  taxableAmount: item.taxableAmount,
  gstAmount: item.gstAmount,
  amount: item.lineTotal,
  lineTotal: item.lineTotal,
  costAtSale: item.costAtSale ?? null,
  costKnown: Boolean(item.costKnown),
});

/**
 * Creates a sales invoice in a single MongoDB transaction.
 *
 * @param {Object} data
 * @returns {Promise<Object>}
 */
const createSale = async (data) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const isHistorical = Boolean(data.isHistorical);
    const stockMode = getStockMode(data.stockMode);

    // 0. If converting from quotation, validate it exists and is open
    let quotation = null;
    if (data.quotationId) {
      quotation = await Quotation.findById(data.quotationId).session(session);
      if (!quotation) {
        throw new Error('Quotation not found');
      }
      if (quotation.status !== 'open') {
        throw new Error(`Quotation is already ${quotation.status} and cannot be converted`);
      }
    }

    // 1. Validate Customer
    const customer = await Customer.findById(data.customerId).session(session);
    if (!customer) {
      throw new Error('Customer not found');
    }
    if (!customer.isActive) {
      throw new Error(`Customer "${customer.name}" is inactive/archived`);
    }

    // 2. Fetch business settings to determine business state for GST
    const settings = await Settings.findOne().session(session).lean();
    const businessState = settings?.state || '';

    // 3. Validate products, units, and aggregate required stock by product
    const productDocsMap = new Map();
    const productStockNeeded = new Map();
    const rawItems = [];

    for (const item of data.items) {
      if (item.productId) {
        const prodIdStr = item.productId.toString();
        let product = productDocsMap.get(prodIdStr);

        if (!product) {
          product = await Product.findById(item.productId).session(session);
          if (!product) {
            throw new Error(`Product not found: ${item.productId}`);
          }
          if (!product.isActive) {
            throw new Error(`Product "${product.name}" is inactive/archived`);
          }
          productDocsMap.set(prodIdStr, product);
          productStockNeeded.set(prodIdStr, 0);
        }

        // Find unit on product
        const productUnit = product.units.find(
          (u) => u.name.toLowerCase() === (item.unit || '').toLowerCase()
        );
        const factor = productUnit ? Number(productUnit.factor) : 1;
        const quantity = Number(item.quantity ?? item.qty);
        const rate = Number(item.rate);
        const discount = Number(item.discount) || 0;

        if (quantity <= 0) {
          throw new Error(`Quantity for "${product.name}" must be greater than 0`);
        }
        if (rate < 0) {
          throw new Error(`Rate for "${product.name}" cannot be negative`);
        }

        const baseQty = roundBaseQty(quantity * factor);
        if (stockMode === 'STOCK') {
          productStockNeeded.set(
            prodIdStr,
            roundBaseQty(productStockNeeded.get(prodIdStr) + baseQty)
          );
        }

        const gstRate = Number(item.gstPercent ?? item.gstRate ?? product.gstRate);
        const description = (item.description || item.productName || product.name).trim();

        rawItems.push({
          product: product._id,
          productName: description || product.name,
          description: description || product.name,
          hsn: product.hsn || '',
          unit: item.unit || product.baseUnit,
          factor,
          quantity,
          rate,
          discount,
          baseQty,
          gstRate,
          costAtSale:
            stockMode === 'STOCK'
              ? round(Number(product.avgCost) || 0)
              : item.costRate == null
              ? null
              : round(item.costRate),
          costKnown: stockMode === 'STOCK' || item.costRate != null,
        });
      } else {
        if (stockMode === 'STOCK' && data.stockMode === 'STOCK' && !isHistorical) {
          throw new Error('Select a product for stock invoices');
        }
        // Free-text / custom self-input product (not added to inventory)
        const productName = (item.description || item.productName || '').trim();
        if (!productName) {
          throw new Error('Product name is required for each line item');
        }
        const quantity = Number(item.quantity ?? item.qty);
        const rate = Number(item.rate);
        const discount = Number(item.discount) || 0;

        if (quantity <= 0) {
          throw new Error(`Quantity for "${productName}" must be greater than 0`);
        }
        if (rate < 0) {
          throw new Error(`Rate for "${productName}" cannot be negative`);
        }

        const factor = 1;
        const baseQty = roundBaseQty(quantity);
        const gstRate = Number(item.gstPercent ?? item.gstRate ?? 0);

        rawItems.push({
          product: null,
          productName,
          description: productName,
          hsn: (item.hsn || '').trim(),
          unit: (item.unit || 'pcs').trim(),
          factor,
          quantity,
          rate,
          discount,
          baseQty,
          gstRate,
          costAtSale:
            stockMode === 'NO_STOCK' && item.costRate != null
              ? round(item.costRate)
              : null,
          costKnown: stockMode === 'NO_STOCK' && item.costRate != null,
        });
      }
    }

    // 4. Stock validation: Check aggregated quantities against available stock (Skip for historical past records)
    if (stockMode === 'STOCK' && !isHistorical) {
      for (const [prodIdStr, neededBaseQty] of productStockNeeded.entries()) {
        const product = productDocsMap.get(prodIdStr);
        if (neededBaseQty > product.currentStock) {
          throw new Error(
            `Insufficient stock for "${product.name}". Required: ${neededBaseQty} ${product.baseUnit}, Available: ${product.currentStock} ${product.baseUnit}.`
          );
        }
      }
    }

    // 5. Calculate GST breakdown
    const gstCalc = calculateGstTotals({
      items: rawItems,
      customerState: customer.state,
      businessState,
    });
    if (gstCalc.items.some((item) => !item.discountValid)) {
      throw new Error('Line discount cannot exceed the line amount');
    }

    const subtotal = gstCalc.subtotal;
    const cgst = gstCalc.cgst;
    const sgst = gstCalc.sgst;
    const igst = gstCalc.igst;
    const grandTotal = gstCalc.grandTotal;

    // 6. Generate or validate invoice number
    let invoiceNo;
    if (data.invoiceNo && data.invoiceNo.trim()) {
      invoiceNo = data.invoiceNo.trim();
      const existing = await Sale.findOne({ invoiceNo }).session(session);
      if (existing) {
        throw new Error(`Invoice number "${invoiceNo}" already exists`);
      }
    } else {
      invoiceNo = await generateInvoiceNo(session);
    }
    const saleDate = parseTransactionDate(data.date);

    // Parse date-wise payments & advances
    let paymentsList = [];
    if (Array.isArray(data.payments) && data.payments.length > 0) {
      paymentsList = data.payments
        .map((p) => ({
          date: p.date ? parseTransactionDate(p.date) : saleDate,
          amount: round(Number(p.amount) || 0, 2),
          paymentMode: p.paymentMode || 'Cash',
          note: (p.note || '').trim(),
        }))
        .filter((p) => p.amount > 0);
    } else if (Number(data.paidAmount) > 0) {
      paymentsList = [
        {
          date: saleDate,
          amount: round(Number(data.paidAmount), 2),
          paymentMode: data.paymentMode || 'Cash',
          note: (data.notes || '').trim(),
        },
      ];
    }

    const paidAmount = sumRounded(paymentsList.map((payment) => payment.amount));

    if (paidAmount < 0) {
      throw new Error('Paid amount cannot be negative');
    }
    if (paidAmount > grandTotal) {
      throw new Error(
        `Total paid / advance amount (₹${paidAmount}) cannot exceed grand total (₹${grandTotal})`
      );
    }

    const dueAmount = round(grandTotal - paidAmount, 2);

    // 7. Deduct stock and prepare StockMovements (Skip for historical past records)
    const stockMovements = [];

    if (stockMode === 'STOCK' && !isHistorical) {
      // First update the product documents in database
      for (const [prodIdStr, neededBaseQty] of productStockNeeded.entries()) {
        const product = productDocsMap.get(prodIdStr);
        product.currentStock = round(product.currentStock - neededBaseQty, 4);
        await product.save({ session });
      }

      // Group line items and record stock movement (only for inventory products)
      for (const item of gstCalc.items) {
        if (!item.product) continue;
        const product = productDocsMap.get(item.product.toString());
        if (!product) continue;

        stockMovements.push({
          product: item.product,
          type: 'sale',
          baseQty: -item.baseQty,
          stockAfter: product.currentStock,
          rate: round(item.rate),
          refType: 'sale',
          refId: invoiceNo,
          note: `Sale Invoice ${invoiceNo}`,
          date: saleDate,
        });
      }

      if (stockMovements.length > 0) {
        await StockMovement.insertMany(stockMovements, { session });
      }
    }

    // 8. Create Sale document
    const customerSnapshot = {
      name: customer.name,
      phone: customer.phone || '',
      address: customer.address || '',
      state: customer.state || '',
      gstin: customer.gstin || '',
    };

    const [sale] = await Sale.create(
      [
        {
          invoiceNo,
          stockMode,
          isHistorical,
          date: saleDate,
          customer: customer._id,
          customerSnapshot,
          items: gstCalc.items.map(toSaleItemDocument),
          subtotal,
          cgst,
          sgst,
          igst,
          grandTotal,
          paidAmount,
          dueAmount,
          paymentMode: paymentsList[0]?.paymentMode || data.paymentMode || 'Cash',
          payments: paymentsList,
          notes: data.notes || '',
          billAttachment: data.billAttachment || undefined,
        },
      ],
      { session }
    );

    // 9. Customer Ledger: DEBIT for grandTotal and CREDIT for each payment/advance
    // Get true current balance mathematically (Opening + Debits - Credits)
    const currentCustomerBalance = await customerService.calculateCustomerBalance(
      customer._id,
      session
    );

    // DEBIT: Sale increases what the customer owes us (or reduces advance)
    let runningBalance = round(currentCustomerBalance + grandTotal, 2);

    await LedgerEntry.create(
      [
        {
          partyType: 'customer',
          partyId: customer._id,
          date: saleDate,
          type: 'debit',
          amount: grandTotal,
          refType: 'sale',
          refId: sale._id,
          narration: isHistorical
            ? `Past Bill / Sale Invoice ${invoiceNo}`
            : `Sale Invoice ${invoiceNo}`,
          balanceAfter: runningBalance,
        },
      ],
      { session }
    );

    // CREDIT for each date-wise payment / advance
    for (let i = 0; i < paymentsList.length; i++) {
      const p = paymentsList[i];
      const pDate = new Date(p.date.getTime() + (i + 1) * 10);
      runningBalance = round(runningBalance - p.amount, 2);
      const narration = p.note
        ? p.note
        : isHistorical
        ? `Payment / Advance for ${invoiceNo} via ${p.paymentMode}`
        : `Payment received for ${invoiceNo} via ${p.paymentMode}`;

      await LedgerEntry.create(
        [
          {
            partyType: 'customer',
            partyId: customer._id,
            date: pDate,
            type: 'credit',
            amount: p.amount,
            refType: 'payment',
            refId: sale._id,
            narration,
            balanceAfter: runningBalance,
          },
        ],
        { session }
      );
    }

    // If converting from quotation, mark quotation as converted and set saleId
    if (quotation) {
      quotation.status = 'converted';
      quotation.saleId = sale._id;
      await quotation.save({ session });
    }

    // Ensure all customer ledger entries are chronologically consistent
    await customerService.recalculateCustomerLedger(customer._id, session);

    await session.commitTransaction();

    const refreshedSale = await Sale.findById(sale._id).lean();
    return refreshedSale || sale;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Get sales list with pagination and search.
 */
const getSales = async ({ search = '', sortBy, sortOrder, page = 1, limit = 20 }) => {
  const query = {};

  if (search && search.trim()) {
    const reg = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [
      { invoiceNo: reg },
      { 'customerSnapshot.name': reg },
      { 'customerSnapshot.phone': reg },
    ];
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
  const skip = (pageNum - 1) * limitNum;

  // Sorting
  let sortOption = { createdAt: -1, date: -1 };
  const order = sortOrder === 'asc' || sortOrder === '1' ? 1 : -1;

  if (sortBy === 'date') {
    sortOption = { date: order, createdAt: order };
  } else if (sortBy === 'grandTotal') {
    sortOption = { grandTotal: order };
  } else if (sortBy === 'invoiceNo') {
    sortOption = { invoiceNo: order };
  } else if (sortBy === 'dueAmount') {
    sortOption = { dueAmount: order };
  }

  const [sales, total] = await Promise.all([
    Sale.find(query).sort(sortOption).skip(skip).limit(limitNum).lean(),
    Sale.countDocuments(query),
  ]);

  return {
    data: sales.map(serializeSale),
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  };
};

/**
 * Get single sale by ID.
 */
const getSaleById = async (id) => {
  const sale = await Sale.findById(id)
    .populate('customer', 'name phone email address gstin state')
    .lean();
  if (!sale) {
    throw new Error('Invoice not found');
  }
  return serializeSale(sale);
};

/**
 * Updates an invoice (sale) document with atomic inventory stock
 * and customer ledger synchronization.
 *
 * @param {string} id
 * @param {Object} data
 * @returns {Promise<Object>}
 */
const updateSale = async (id, data) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const sale = await Sale.findById(id).session(session);
    if (!sale) {
      throw new Error('Invoice not found');
    }

    const oldCustomerId = sale.customer;
    const previousStockMode = getStockMode(sale.stockMode);
    const stockMode = getStockMode(data.stockMode ?? sale.stockMode);

    // 1. Validate Customer
    const customer = await Customer.findById(data.customerId).session(session);
    if (!customer) {
      throw new Error('Customer not found');
    }
    if (!customer.isActive) {
      throw new Error(`Customer "${customer.name}" is inactive/archived`);
    }

    // 2. Fetch business settings to determine business state for GST
    const settings = await Settings.findOne().session(session).lean();
    const businessState = settings?.state || '';

    // 3. Revert old stock deduction (unless historical invoice)
    if (!sale.isHistorical && previousStockMode === 'STOCK') {
      for (const oldItem of sale.items) {
        if (!oldItem.product) continue;
        const prod = await Product.findById(oldItem.product).session(session);
        if (prod) {
          prod.currentStock = round(prod.currentStock + oldItem.baseQty, 4);
          await prod.save({ session });
        }
      }

      // Delete old stock movements linked to this invoice
      await StockMovement.deleteMany({ refId: sale.invoiceNo, refType: 'sale' }).session(session);
      await StockMovement.deleteMany({ refId: sale._id, refType: 'sale' }).session(session);
    }

    // Delete old customer ledger entries linked to this invoice
    await LedgerEntry.deleteMany({
      partyType: 'customer',
      refId: sale._id,
      refType: { $in: ['sale', 'payment', 'receipt', 'invoice'] },
    }).session(session);

    // 4. Validate products, units, and check stock availability for new items
    const productDocsMap = new Map();
    const productStockNeeded = new Map();
    const rawItems = [];

    for (const item of data.items) {
      if (item.productId) {
        const prodIdStr = item.productId.toString();
        let product = productDocsMap.get(prodIdStr);

        if (!product) {
          product = await Product.findById(item.productId).session(session);
          if (!product) {
            throw new Error(`Product not found: ${item.productId}`);
          }
          if (!product.isActive) {
            throw new Error(`Product "${product.name}" is inactive/archived`);
          }
          productDocsMap.set(prodIdStr, product);
          productStockNeeded.set(prodIdStr, 0);
        }

        const productUnit = product.units.find(
          (u) => u.name.toLowerCase() === (item.unit || '').toLowerCase()
        );
        const factor = productUnit ? Number(productUnit.factor) : 1;
        const quantity = Number(item.quantity ?? item.qty);
        const rate = Number(item.rate);
        const discount = Number(item.discount) || 0;

        if (quantity <= 0) {
          throw new Error(`Quantity for "${product.name}" must be greater than 0`);
        }
        if (rate < 0) {
          throw new Error(`Rate for "${product.name}" cannot be negative`);
        }

        const baseQty = roundBaseQty(quantity * factor);
        if (stockMode === 'STOCK') {
          productStockNeeded.set(
            prodIdStr,
            roundBaseQty(productStockNeeded.get(prodIdStr) + baseQty)
          );
        }

        const gstRate = Number(item.gstPercent ?? item.gstRate ?? product.gstRate);
        const description = (item.description || item.productName || product.name).trim();

        rawItems.push({
          product: product._id,
          productName: description || product.name,
          description: description || product.name,
          hsn: product.hsn || '',
          unit: item.unit || product.baseUnit,
          factor,
          quantity,
          rate,
          discount,
          baseQty,
          gstRate,
          costAtSale:
            stockMode === 'STOCK'
              ? round(Number(product.avgCost) || 0)
              : item.costRate == null
              ? null
              : round(item.costRate),
          costKnown: stockMode === 'STOCK' || item.costRate != null,
        });
      } else {
        if (stockMode === 'STOCK' && data.stockMode === 'STOCK' && !sale.isHistorical) {
          throw new Error('Select a product for stock invoices');
        }
        // Custom one-off item without productId
        const productName = (item.description || item.productName || '').trim();
        if (!productName) {
          throw new Error('Product name is required for each line item');
        }
        const quantity = Number(item.quantity ?? item.qty);
        const rate = Number(item.rate);
        const factor = Number(item.factor) || 1;
        const discount = Number(item.discount) || 0;
        const baseQty = roundBaseQty(quantity * factor);
        const gstRate = Number(item.gstPercent ?? item.gstRate ?? 0);

        rawItems.push({
          product: null,
          productName,
          description: productName,
          hsn: item.hsn || '',
          unit: item.unit || 'unit',
          factor,
          quantity,
          rate,
          discount,
          baseQty,
          gstRate,
          costAtSale:
            stockMode === 'NO_STOCK' && item.costRate != null
              ? round(item.costRate)
              : null,
          costKnown: stockMode === 'NO_STOCK' && item.costRate != null,
        });
      }
    }

    // 5. Stock check and deduction (skip if historical past record)
    if (!sale.isHistorical && stockMode === 'STOCK') {
      for (const [prodIdStr, neededQty] of productStockNeeded.entries()) {
        const product = productDocsMap.get(prodIdStr);
        if (product.currentStock < neededQty) {
          throw new Error(
            `Insufficient stock for "${product.name}". Available: ${product.currentStock} ${product.baseUnit}, Required: ${neededQty} ${product.baseUnit}`
          );
        }
      }

      // Deduct stock and record StockMovement
      const invoiceDate = data.date ? parseTransactionDate(data.date) : sale.date;
      for (const item of rawItems) {
        if (!item.product) continue;
        const product = productDocsMap.get(item.product.toString());
        const newStock = roundBaseQty(product.currentStock - item.baseQty);
        product.currentStock = newStock;
        await product.save({ session });

        await StockMovement.create(
          [
            {
              product: product._id,
              type: 'sale',
              baseQty: -item.baseQty,
              stockAfter: newStock,
              rate: round(item.rate / item.factor),
              refType: 'sale',
              refId: sale.invoiceNo || sale._id,
              note: `Invoice ${sale.invoiceNo}`,
              date: invoiceDate,
            },
          ],
          { session }
        );
      }
    }

    // 6. Calculate GST breakdown
    const gstCalc = calculateGstTotals({
      items: rawItems,
      customerState: customer.state,
      businessState,
    });
    if (gstCalc.items.some((item) => !item.discountValid)) {
      throw new Error('Line discount cannot exceed the line amount');
    }

    const subtotal = gstCalc.subtotal;
    const cgst = gstCalc.cgst;
    const sgst = gstCalc.sgst;
    const igst = gstCalc.igst;
    const grandTotal = gstCalc.grandTotal;

    const paidAmount = round(Number(data.paidAmount) || 0, 2);
    if (paidAmount < 0) {
      throw new Error('Paid amount cannot be negative');
    }
    if (paidAmount > grandTotal) {
      throw new Error(`Paid amount (₹${paidAmount}) cannot exceed grand total (₹${grandTotal})`);
    }
    const dueAmount = round(grandTotal - paidAmount, 2);

    const invoiceDate = data.date ? parseTransactionDate(data.date) : sale.date;

    // 7. Record Customer Ledger Entries on the exact invoice date
    const debitEntryDate = invoiceDate;
    await LedgerEntry.create(
      [
        {
          partyType: 'customer',
          partyId: customer._id,
          date: debitEntryDate,
          type: 'debit',
          amount: grandTotal,
          refType: 'sale',
          refId: sale._id,
          narration: `Invoice ${sale.invoiceNo}`,
          balanceAfter: 0,
        },
      ],
      { session }
    );

    if (paidAmount > 0) {
      const creditEntryDate = new Date(debitEntryDate.getTime() + 10);
      await LedgerEntry.create(
        [
          {
            partyType: 'customer',
            partyId: customer._id,
            date: creditEntryDate,
            type: 'credit',
            amount: paidAmount,
            refType: 'payment',
            refId: sale._id,
            narration: `Payment received for ${sale.invoiceNo} via ${data.paymentMode || 'Cash'}`,
            balanceAfter: 0,
          },
        ],
        { session }
      );
    }

    // Recalculate customer running balances chronologically for exact ledger statement
    await customerService.recalculateCustomerLedger(customer._id, session);
    if (oldCustomerId && oldCustomerId.toString() !== customer._id.toString()) {
      await customerService.recalculateCustomerLedger(oldCustomerId, session);
    }

    // 8. Update Customer name if updated on invoice
    const finalCustomerName = data.customerName && data.customerName.trim()
      ? data.customerName.trim()
      : customer.name;
    const finalCustomerPhone = data.customerPhone !== undefined
      ? data.customerPhone.trim()
      : (customer.phone || '');
    const finalCustomerAddress = data.customerAddress !== undefined
      ? data.customerAddress.trim()
      : (customer.address || '');

    if (finalCustomerName !== customer.name) {
      customer.name = finalCustomerName;
      await customer.save({ session });
    }

    // 9. Update Sale document fields
    sale.customer = customer._id;
    sale.customerSnapshot = {
      name: finalCustomerName,
      phone: finalCustomerPhone,
      address: finalCustomerAddress,
      state: customer.state || '',
      gstin: customer.gstin || '',
    };
    sale.stockMode = stockMode;
    sale.date = invoiceDate;
    sale.items = gstCalc.items.map(toSaleItemDocument);
    sale.subtotal = subtotal;
    sale.cgst = cgst;
    sale.sgst = sgst;
    sale.igst = igst;
    sale.grandTotal = grandTotal;
    sale.paidAmount = paidAmount;
    sale.dueAmount = dueAmount;
    sale.paymentMode = paidAmount > 0 ? data.paymentMode || 'Cash' : 'Cash';
    sale.notes = data.notes !== undefined ? data.notes : sale.notes;
    if (data.billAttachment !== undefined) {
      sale.billAttachment = data.billAttachment;
    }
    sale.payments = paidAmount > 0 ? [
      {
        amount: paidAmount,
        paymentMode: data.paymentMode || 'Cash',
        date: invoiceDate,
        note: `Payment for ${sale.invoiceNo}`
      }
    ] : [];

    await sale.save({ session });
    await session.commitTransaction();

    return sale;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Deletes a sale invoice in a transaction, restores product stock,
 * records StockMovement audit entries, removes related customer ledger entries,
 * reconciles customer balances, and unlinks any converted quotation.
 *
 * @param {string} id
 * @returns {Promise<Object>}
 */
const deleteSale = async (id) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const sale = await Sale.findById(id).session(session);
    if (!sale) {
      throw new Error('Invoice not found');
    }

    const cancelDate = new Date();

    // 1. Restore product stock and record reversing StockMovements (skip if historical past record)
    if (!sale.isHistorical && getStockMode(sale.stockMode) === 'STOCK') {
      for (const item of sale.items) {
        const productId = item.productId || item.product;
        if (!productId) continue;
        const product = await Product.findById(productId).session(session);
        if (product) {
          const baseQty =
            item.baseQty ??
            roundBaseQty(Number(item.qty ?? item.quantity) * Number(item.factor || 1));
          const newStock = roundBaseQty(product.currentStock + baseQty);
          product.currentStock = newStock;
          await product.save({ session });

          await StockMovement.create(
            [
              {
                product: product._id,
                type: 'sale_cancel',
                baseQty,
                stockAfter: newStock,
                rate: round(item.rate),
                refType: 'sale_cancel',
                refId: sale.invoiceNo,
                note: `Invoice deleted: ${sale.invoiceNo}`,
                date: cancelDate,
              },
            ],
            { session }
          );
        }
      }
    }

    // 2. Remove ledger entries generated for this sale
    await LedgerEntry.deleteMany(
      {
        partyType: 'customer',
        partyId: sale.customer,
        refId: sale._id,
      },
      { session }
    );

    // 4. If any quotation was converted into this sale, revert its status to 'open' and clear saleId
    await Quotation.updateMany(
      { saleId: sale._id },
      { $set: { status: 'open', saleId: null } },
      { session }
    );

    // 5. Delete the Sale document
    await Sale.findByIdAndDelete(id).session(session);

    // 6. Recalculate customer ledger after sale deletion
    await customerService.recalculateCustomerLedger(sale.customer, session);

    // Clean up bill attachment in background if exists
    if (sale.billAttachment?.fileId) {
      deleteFromVaisBucket(sale.billAttachment.fileId).catch(() => {});
    }

    await session.commitTransaction();
    return { success: true, invoiceNo: sale.invoiceNo };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Attaches or replaces a bill attachment for a sale.
 *
 * @param {string} saleId
 * @param {Object} attachmentData
 * @returns {Promise<Object>}
 */
const attachBillToSale = async (saleId, attachmentData) => {
  const sale = await Sale.findById(saleId);
  if (!sale) {
    throw new Error('Invoice not found');
  }

  // If replacing an existing file, clean up the old file
  const oldFileId = sale.billAttachment?.fileId;
  if (oldFileId && oldFileId !== attachmentData.fileId) {
    deleteFromVaisBucket(oldFileId).catch(() => {});
  }

  sale.billAttachment = {
    fileId: attachmentData.fileId || '',
    fileName: attachmentData.fileName || attachmentData.name || '',
    fileUrl: attachmentData.fileUrl || attachmentData.url || '',
    fileType: attachmentData.fileType || '',
    mimeType: attachmentData.mimeType || '',
    size: attachmentData.size || 0,
    uploadedAt: attachmentData.uploadedAt ? new Date(attachmentData.uploadedAt) : new Date(),
  };

  await sale.save();
  return sale;
};

/**
 * Removes the bill attachment from a sale.
 *
 * @param {string} saleId
 * @returns {Promise<Object>}
 */
const removeBillAttachment = async (saleId) => {
  const sale = await Sale.findById(saleId);
  if (!sale) {
    throw new Error('Invoice not found');
  }

  const fileId = sale.billAttachment?.fileId;
  if (fileId) {
    deleteFromVaisBucket(fileId).catch(() => {});
  }

  sale.billAttachment = {
    fileId: '',
    fileName: '',
    fileUrl: '',
    fileType: '',
    mimeType: '',
    size: 0,
    uploadedAt: null,
  };

  await sale.save();
  return sale;
};

module.exports = {
  createSale,
  updateSale,
  getSales,
  getSaleById,
  deleteSale,
  attachBillToSale,
  removeBillAttachment,
};
