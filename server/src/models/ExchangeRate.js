import mongoose from 'mongoose';
const { Schema } = mongoose;
// Global FX rates — not workspace-owned. One rate per currency pair per day.
const exchangeRateSchema = new Schema({
  fromCurrency: { type: String, required: true, uppercase: true, trim: true },
  toCurrency: { type: String, required: true, uppercase: true, trim: true },
  date: { type: Date, required: true, index: true },
  rate: { type: Number, required: true },
  source: { type: String, default: 'manual' },
}, { timestamps: true });
exchangeRateSchema.index({ fromCurrency: 1, toCurrency: 1, date: 1 }, { unique: true });
export default mongoose.model('ExchangeRate', exchangeRateSchema);
