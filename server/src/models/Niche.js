import mongoose from 'mongoose';
const { Schema } = mongoose;
const nicheSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  name: { type: String, required: true, trim: true },
  category: { type: String, trim: true },
  marketplace: { type: String, default: 'amazon.com' },
  description: { type: String },
  opportunityScore: { type: Number, min: 0, max: 100 },
  competitionLevel: { type: String, enum: ['low', 'medium', 'high', 'unknown'], default: 'unknown' },
}, { timestamps: true });
nicheSchema.index({ workspaceId: 1, name: 1, marketplace: 1 }, { unique: true });
export default mongoose.model('Niche', nicheSchema);
