import mongoose from 'mongoose';
const { Schema } = mongoose;

// Raw import records — the verbatim source row of every imported file, kept
// so an import can be REPROCESSED (stages 5-9 of the pipeline) without
// re-uploading the file, e.g. after a column-mapping or validator fix.
// (See parsers/importPipeline.js and services/importService.js
// `reprocessImport()`.)
//
// Cap: at most 10,000 raw rows are stored per import job (the first 10,000
// rows of the file, in order). Larger files still import fully — only the
// stored raw copy is truncated, and the truncation is noted on the
// ImportJob message, so reprocessing a huge file may miss its tail rows.
const rawRecordSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  importJobId: { type: Schema.Types.ObjectId, ref: 'ImportJob', required: true, index: true },
  reportType: { type: String, required: true, trim: true },
  sourceFileName: { type: String, trim: true },
  // 1-based data-row number in the source file (header is row 1).
  rowNumber: { type: Number, required: true },
  // The raw row exactly as parsed (keys are normalized headers), verbatim.
  rawData: { type: Schema.Types.Mixed, required: true },
  // Dedupe key hash for the normalized row, when known (see parsers/dedupe.js).
  normalizedId: { type: String, trim: true, index: true },
  // Outcome of the last processing pass over this row.
  status: { type: String, enum: ['pending', 'valid', 'invalid', 'duplicate'], default: 'pending' },
  // Validation / processing error for this row, when status is 'invalid'.
  error: { type: String },
}, { timestamps: true });

rawRecordSchema.index({ workspaceId: 1, importJobId: 1 });
rawRecordSchema.index({ workspaceId: 1, importJobId: 1, rowNumber: 1 }, { unique: true });

export default mongoose.model('RawRecord', rawRecordSchema);
