import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { baseSchemaOptions } from './plugins.js';

const adminUserSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['site_admin'], default: 'site_admin' },
    // Bumped on password change so older sign-in tokens stop working.
    tokenVersion: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
    lastLoginAt: { type: Date, default: null }
  },
  {
    ...baseSchemaOptions,
    toJSON: {
      ...baseSchemaOptions.toJSON,
      transform(_doc, ret) {
        ret.id = String(ret._id);
        delete ret._id;
        delete ret.passwordHash;
        return ret;
      }
    }
  }
);

adminUserSchema.methods.verifyPassword = function verifyPassword(password) {
  return bcrypt.compare(String(password ?? ''), this.passwordHash);
};

adminUserSchema.statics.hashPassword = password => bcrypt.hash(String(password), 12);

export const AdminUser = mongoose.model('AdminUser', adminUserSchema, 'admin_users');
