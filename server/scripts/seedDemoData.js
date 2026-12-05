const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const Customer = require('../models/Customer');
const Expense = require('../models/Expense');
const Product = require('../models/Product');
const Purchase = require('../models/Purchase');
const Quotation = require('../models/Quotation');
const Sale = require('../models/Sale');
const Settings = require('../models/Settings');
const Supplier = require('../models/Supplier');
const { createSale } = require('../services/saleService');
const { createPurchase } = require('../services/purchaseService');
const { createQuotation } = require('../services/quotationService');
const { createExpense } = require('../services/expenseService');
const { calculateGstTotals, round } = require('../utils/money');

const SEED_TAG = 'BJ-DEMO-2026';
const LOCAL_MONGO_URI =
  'mongodb://127.0.0.1:27017/construction_db?replicaSet=rs0';
const EXPECTED_COUNTS = {
  customers: 8,
  suppliers: 5,
  products: 12,
  purchases: 5,
  sales: 8,
  quotations: 5,
  expenses: 5,
};

const productSpecs = [
  {
    label: 'Notebook',
    category: 'Stationery',
    hsn: '',
    gstRate: 12,
    baseUnit: 'piece',
    alternateUnit: 'carton',
    factor: 20,
    salePrice: 55,
    purchaseRate: 35,
  },
  {
    label: 'Printer Paper',
    category: 'Office Supplies',
    hsn: '',
    gstRate: 12,
    baseUnit: 'ream',
    alternateUnit: 'carton',
    factor: 5,
    salePrice: 320,
    purchaseRate: 250,
  },
  {
    label: 'Storage Box',
    category: 'Packaging',
    hsn: '',
    gstRate: 5,
    baseUnit: 'piece',
    alternateUnit: 'carton',
    factor: 12,
    salePrice: 85,
    purchaseRate: 55,
  },
  {
    label: 'Shipping Packet',
    category: 'Packaging',
    hsn: '',
    gstRate: 5,
    baseUnit: 'piece',
    alternateUnit: 'box',
    factor: 50,
    salePrice: 8,
    purchaseRate: 5,
  },
  {
    label: 'Water Bottle',
    category: 'Home & Kitchen',
    hsn: '',
    gstRate: 5,
    baseUnit: 'piece',
    alternateUnit: 'carton',
    factor: 12,
    salePrice: 120,
    purchaseRate: 75,
  },
  {
    label: 'Cleaning Solution',
    category: 'Cleaning',
    hsn: '',
    gstRate: 18,
    baseUnit: 'litre',
    alternateUnit: 'carton',
    factor: 6,
    salePrice: 180,
    purchaseRate: 125,
  },
  {
    label: 'USB Cable',
    category: 'Electronics',
    hsn: '',
    gstRate: 18,
    baseUnit: 'piece',
    alternateUnit: 'pack',
    factor: 10,
    salePrice: 160,
    purchaseRate: 105,
  },
  {
    label: 'Desk Lamp',
    category: 'Electronics',
    hsn: '',
    gstRate: 18,
    baseUnit: 'piece',
    alternateUnit: 'box',
    factor: 4,
    salePrice: 850,
    purchaseRate: 620,
  },
  {
    label: 'Tea Mug',
    category: 'Home & Kitchen',
    hsn: '',
    gstRate: 18,
    baseUnit: 'piece',
    alternateUnit: 'set',
    factor: 4,
    salePrice: 180,
    purchaseRate: 110,
  },
  {
    label: 'Hand Soap',
    category: 'Personal Care',
    hsn: '',
    gstRate: 18,
    baseUnit: 'bottle',
    alternateUnit: 'carton',
    factor: 12,
    salePrice: 95,
    purchaseRate: 62,
  },
  {
    label: 'Cotton Towel',
    category: 'Home & Living',
    hsn: '',
    gstRate: 5,
    baseUnit: 'piece',
    alternateUnit: 'set',
    factor: 2,
    salePrice: 260,
    purchaseRate: 175,
  },
  {
    label: 'Printer Ink Cartridge',
    category: 'Office Supplies',
    hsn: '',
    gstRate: 18,
    baseUnit: 'piece',
    alternateUnit: 'pack',
    factor: 4,
    salePrice: 720,
    purchaseRate: 510,
  },
];

const expenseSpecs = [
  {
    category: 'Office Supplies',
    amount: 4850,
    payee: 'Demo Office Supplier',
    paymentMethod: 'Bank Transfer',
  },
  { category: 'Payroll', amount: 7200, payee: 'Demo Operations Team', paymentMethod: 'Cash' },
  { category: 'Delivery', amount: 2350, payee: 'Demo Delivery Service', paymentMethod: 'UPI' },
  { category: 'Equipment', amount: 5600, payee: 'Demo Equipment Rental', paymentMethod: 'Cheque' },
  { category: 'Utilities', amount: 1650, payee: 'Demo Utilities Provider', paymentMethod: 'Card' },
];

const dateDaysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
const ordinal = (index) => String(index + 1).padStart(2, '0');
const taggedName = (kind, index) => `${SEED_TAG} ${kind} ${ordinal(index)}`;

const isLocalMongoUri = (uri) => {
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/([^/?]+)/i);
  if (!match) return false;

  const authority = match[1].split('@').pop();
  const hosts = authority.split(',').map((entry) => {
    if (entry.startsWith('[')) return entry.slice(1, entry.indexOf(']'));
    return entry.split(':')[0].toLowerCase();
  });
  const allowedHosts = new Set(['localhost', '127.0.0.1', '::1']);

  return hosts.length > 0 && hosts.every((host) => allowedHosts.has(host));
};

const getOrCreate = async (Model, filter, data) => {
  const existing = await Model.findOne(filter);
  return existing || Model.create(data);
};

const seedCustomers = async (businessState) => {
  const customers = [];
  for (let index = 0; index < EXPECTED_COUNTS.customers; index += 1) {
    customers.push(
      await getOrCreate(
        Customer,
        { name: taggedName('Customer', index) },
        {
          name: taggedName('Customer', index),
          phone: String(9000000001 + index),
          address: `${index + 1} Demo Market Road, Kolkata`,
          state: index % 2 === 0 ? businessState : 'Karnataka',
          isActive: true,
        }
      )
    );
  }
  return customers;
};

const seedSuppliers = async (businessState) => {
  const suppliers = [];
  for (let index = 0; index < EXPECTED_COUNTS.suppliers; index += 1) {
    suppliers.push(
      await getOrCreate(
        Supplier,
        { name: taggedName('Supplier', index) },
        {
          name: taggedName('Supplier', index),
          phone: String(9100000001 + index),
          email: `demo-supplier-${ordinal(index)}@example.test`,
          address: `${index + 1} Demo Trade Road, Kolkata`,
          state: businessState,
          isActive: true,
        }
      )
    );
  }
  return suppliers;
};

const seedProducts = async () => {
  const products = [];
  for (const spec of productSpecs) {
    const name = `${SEED_TAG} ${spec.label}`;
    const units = [
      { name: spec.baseUnit, factor: 1, sellingPrice: spec.salePrice },
      {
        name: spec.alternateUnit,
        factor: spec.factor,
        sellingPrice: round(spec.salePrice * spec.factor * 0.95),
      },
    ];
    products.push(
      await getOrCreate(
        Product,
        { name },
        {
          name,
          category: spec.category,
          hsn: spec.hsn,
          gstRate: spec.gstRate,
          baseUnit: spec.baseUnit,
          units,
          currentStock: 0,
          avgCost: 0,
          lastPurchaseRate: 0,
          minStock: 5,
          isActive: true,
        }
      )
    );
  }
  return products;
};

const seedPurchases = async (suppliers, products) => {
  for (let index = 0; index < EXPECTED_COUNTS.purchases; index += 1) {
    const notes = `${SEED_TAG} purchase ${ordinal(index)}`;
    if (await Purchase.exists({ notes })) continue;

    const items = [0, 1, 2].map((offset) => {
      const productIndex = (index * 3 + offset) % products.length;
      const product = products[productIndex];
      return {
        productId: product._id.toString(),
        unit: product.baseUnit,
        quantity: 12,
        rate: productSpecs[productIndex].purchaseRate,
        gstRate: product.gstRate,
      };
    });

    await createPurchase({
      supplierId: suppliers[index % suppliers.length]._id.toString(),
      supplierInvoiceNo: `${SEED_TAG}-SUP-${ordinal(index)}`,
      date: dateDaysAgo(12 + index * 24),
      items,
      paidAmount: 0,
      paymentMode: 'Bank Transfer',
      notes,
    });
  }
};

const makeSaleItems = (index, products) => {
  if (index < 6) {
    return [0, 1].map((offset) => {
      const productIndex = (index * 2 + offset) % products.length;
      const product = products[productIndex];
      return {
        productId: product._id.toString(),
        description: product.name,
        unit: product.baseUnit,
        quantity: 1 + (index % 2),
        rate: productSpecs[productIndex].salePrice,
        gstPercent: product.gstRate,
      };
    });
  }

  return [
    {
      description: `${SEED_TAG} Product setup service`,
      unit: 'service',
      quantity: 1,
      rate: 3250,
      gstPercent: 18,
      costRate: 1750,
    },
    {
      description: `${SEED_TAG} Delivery service`,
      unit: 'service',
      quantity: 1,
      rate: 900,
      gstPercent: 5,
    },
  ];
};

const seedSales = async (customers, products, businessState) => {
  for (let index = 0; index < EXPECTED_COUNTS.sales; index += 1) {
    const notes = `${SEED_TAG} sale ${ordinal(index)}`;
    if (await Sale.exists({ notes })) continue;

    const customer = customers[index % customers.length];
    const stockMode = index < 6 ? 'STOCK' : 'NO_STOCK';
    const items = makeSaleItems(index, products);
    const totals = calculateGstTotals({
      items,
      customerState: customer.state,
      businessState,
    });

    await createSale({
      customerId: customer._id.toString(),
      stockMode,
      date: dateDaysAgo(5 + index * 21),
      items,
      paidAmount: round(totals.grandTotal * (index % 2 === 0 ? 0.35 : 0.65)),
      paymentMode: index % 2 === 0 ? 'UPI' : 'Cash',
      notes,
    });
  }
};

const seedQuotations = async (customers, products) => {
  for (let index = 0; index < EXPECTED_COUNTS.quotations; index += 1) {
    const notes = `${SEED_TAG} quotation ${ordinal(index)}`;
    if (await Quotation.exists({ notes })) continue;

    const date = dateDaysAgo(index * 17);
    const productIndex = (index * 2) % products.length;
    const product = products[productIndex];
    await createQuotation({
      customerId: customers[index % customers.length]._id.toString(),
      date,
      validUntil: new Date(date.getTime() + 15 * 24 * 60 * 60 * 1000),
      items: [
        {
          productId: product._id.toString(),
          unit: product.baseUnit,
          quantity: 10 + index,
          rate: productSpecs[productIndex].salePrice,
          gstRate: product.gstRate,
        },
      ],
      notes,
    });
  }
};

const seedExpenses = async () => {
  for (let index = 0; index < EXPECTED_COUNTS.expenses; index += 1) {
    const notes = `${SEED_TAG} expense ${ordinal(index)}`;
    if (await Expense.exists({ notes })) continue;

    await createExpense({
      ...expenseSpecs[index],
      date: dateDaysAgo(7 + index * 26),
      notes,
      status: 'active',
    });
  }
};

const getSeedCounts = async () => {
  const taggedPattern = new RegExp(`^${SEED_TAG}`);
  const [customers, suppliers, products, purchases, sales, quotations, expenses] =
    await Promise.all([
      Customer.countDocuments({ name: taggedPattern }),
      Supplier.countDocuments({ name: taggedPattern }),
      Product.countDocuments({ name: taggedPattern }),
      Purchase.countDocuments({ notes: new RegExp(`^${SEED_TAG} purchase `) }),
      Sale.countDocuments({ notes: new RegExp(`^${SEED_TAG} sale `) }),
      Quotation.countDocuments({ notes: new RegExp(`^${SEED_TAG} quotation `) }),
      Expense.countDocuments({ notes: new RegExp(`^${SEED_TAG} expense `) }),
    ]);

  return { customers, suppliers, products, purchases, sales, quotations, expenses };
};

const run = async () => {
  if (!process.argv.includes('--confirm-local')) {
    throw new Error('Pass --confirm-local to confirm this is a local development database.');
  }

  const mongoUri = process.env.MONGODB_URI || LOCAL_MONGO_URI;
  if (!isLocalMongoUri(mongoUri)) {
    throw new Error('Refusing to seed a non-local MongoDB host.');
  }

  await mongoose.connect(mongoUri);
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName) {
    throw new Error('MongoDB must be running as a replica set to seed transactional data.');
  }

  const settings = await Settings.findOne().lean();
  const businessState = settings?.state || 'West Bengal';
  const customers = await seedCustomers(businessState);
  const suppliers = await seedSuppliers(businessState);
  const products = await seedProducts();

  await seedPurchases(suppliers, products);
  await seedSales(customers, products, businessState);
  await seedQuotations(customers, products);
  await seedExpenses();

  const counts = await getSeedCounts();
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const expectedTotal = Object.values(EXPECTED_COUNTS).reduce(
    (sum, count) => sum + count,
    0
  );
  console.info(`[Demo seed] Connected to local database "${mongoose.connection.name}".`);
  console.info('[Demo seed] Verified sample document counts:', counts);
  console.info(
    `[Demo seed] Verified ${total} tagged core documents (expected ${expectedTotal}).`
  );

  if (total !== expectedTotal) {
    throw new Error(`Expected ${expectedTotal} tagged core documents, found ${total}.`);
  }
};

if (require.main === module) {
  run()
    .catch((error) => {
      console.error('[Demo seed error]', error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    });
}
