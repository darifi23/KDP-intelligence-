import mongoose from 'mongoose';
const { Schema } = mongoose;
const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  // Password reset: ONLY the SHA-256 hash of the token is stored, never
  // the token itself, plus a 1h expiry. The token is single-use: it is
  // cleared as soon as the password is reset. See services/authService.js
  // forgotPassword()/resetPassword(). No email provider is configured, so
  // in non-production the reset URL is returned/logged (dev-only) instead
  // of emailed; in production the user must obtain the link from an admin
  // or from the configured email flow when one is added.
  resetPasswordTokenHash: { type: String, select: false },
  resetPasswordExpires: { type: Date, select: false },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },
  lastLoginAt: { type: Date },
}, { timestamps: true });
export default mongoose.model('User', userSchema);
