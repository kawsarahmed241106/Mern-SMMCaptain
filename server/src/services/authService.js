import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AdminUser } from '../models/index.js';
import { unauthorized } from '../utils/httpError.js';

// Equalises timing for unknown emails so attackers cannot probe which accounts exist.
let dummyHash;
const getDummyHash = () => (dummyHash ??= bcrypt.hashSync('smmcaptain-timing-equaliser', 12));

export function signAdminToken(admin) {
  return jwt.sign(
    { sub: String(admin._id), role: admin.role, tv: admin.tokenVersion },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn, issuer: 'smmcaptain' }
  );
}

export async function loginAdmin(email, password) {
  const normalized = String(email ?? '').trim().toLowerCase();
  const admin = normalized ? await AdminUser.findOne({ email: normalized }).select('+passwordHash') : null;
  if (!admin) {
    await bcrypt.compare(String(password ?? ''), getDummyHash());
    throw unauthorized('Invalid email or password.');
  }
  if (!(await admin.verifyPassword(password))) throw unauthorized('Invalid email or password.');
  admin.lastLoginAt = new Date();
  await admin.save();
  return { token: signAdminToken(admin), admin: { id: admin.id, email: admin.email, role: admin.role } };
}

/** Resolves a bearer token to the admin account it belongs to, or throws 401. */
export async function authenticateToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, { issuer: 'smmcaptain' });
  } catch {
    throw unauthorized('Your admin session expired. Sign in again.');
  }
  const admin = await AdminUser.findById(payload.sub).select('+passwordHash');
  if (!admin || admin.role !== 'site_admin' || admin.tokenVersion !== payload.tv) {
    throw unauthorized('Your admin session is no longer valid. Sign in again.');
  }
  return admin;
}
