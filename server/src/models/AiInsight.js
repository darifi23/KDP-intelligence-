import mongoose from 'mongoose';
const { Schema } = mongoose;
const aiInsightSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  type: { type: String, enum: ['recommendation', 'alert', 'opportunity', 'summary', 'report'], required: true },
  title: { type: String, required: true, trim: true },
  body: { type: String, required: true },
  severity: { type: String, enum: ['info', 'warning', 'critical'], default: 'info' },
  status: { type: String, enum: ['unread', 'read', 'dismissed', 'acted'], default: 'unread' },
  relatedBookId: { type: Schema.Types.ObjectId, ref: 'Book' },
  relatedCampaignId: { type: Schema.Types.ObjectId, ref: 'Campaign' },
  data: { type: Schema.Types.Mixed, default: {} },
  model: { type: String, trim: true },
  // Which analysis mode produced this insight. 'llm' = the configured LLM
  // (see integrations/aiProvider.js) wrote the prose on top of the
  // deterministic analyst; 'deterministic' = rule-based analyst only
  // (no LLM configured, or the LLM call failed and we fell back honestly).
  mode: { type: String, enum: ['llm', 'deterministic'], default: 'deterministic', index: true },
  // LLM provider label (e.g. 'openai', 'anthropic') — only set when mode is 'llm'.
  provider: { type: String, trim: true },
}, { timestamps: true });
aiInsightSchema.index({ workspaceId: 1, status: 1, createdAt: -1 });
export default mongoose.model('AiInsight', aiInsightSchema);
