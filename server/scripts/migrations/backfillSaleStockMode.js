require('dotenv').config();
const mongoose = require('mongoose');
const Sale = require('../../models/Sale');

const mongoURI =
  process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/construction_db?replicaSet=rs0';

const migrate = async () => {
  try {
    await mongoose.connect(mongoURI);
    const cursor = Sale.collection.find({ stockMode: { $exists: false } });
    let updated = 0;

    for await (const sale of cursor) {
      const items = (sale.items || []).map((item) => ({
        ...item,
        productId: item.productId || item.product || null,
        description: item.description || item.productName || '',
        qty: item.qty ?? item.quantity,
        discount: item.discount ?? 0,
        gstPercent: item.gstPercent ?? item.gstRate ?? 0,
        lineTotal: item.lineTotal ?? item.amount,
        costAtSale: item.costAtSale ?? null,
        costKnown: item.costKnown ?? false,
      }));

      await Sale.collection.updateOne(
        { _id: sale._id },
        { $set: { stockMode: 'STOCK', items } }
      );
      updated += 1;
    }

    console.log(`Backfilled STOCK mode on ${updated} legacy invoice(s).`);
  } catch (error) {
    console.error('Invoice stock-mode migration failed:', error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

migrate();
