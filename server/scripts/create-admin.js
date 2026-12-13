// Creates a site admin, or resets an existing admin's password.
// Usage: npm run admin:create -- --email admin@example.com --password "a long password"
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { AdminUser } from '../src/models/index.js';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    password: { type: 'string' }
  }
});

const email = String(values.email || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = String(values.password || process.env.ADMIN_PASSWORD || '');

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Provide a valid --email.');
  process.exit(1);
}
if (password.length < 10) {
  console.error('Provide a --password of at least 10 characters.');
  process.exit(1);
}
if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is not set. Fill in .env in the project root first.');
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI);
const passwordHash = await AdminUser.hashPassword(password);
const existing = await AdminUser.findOne({ email });
if (existing) {
  existing.passwordHash = passwordHash;
  existing.tokenVersion += 1; // signs out existing sessions
  await existing.save();
  console.log(`Password updated for ${email}.`);
} else {
  await AdminUser.create({ email, passwordHash });
  console.log(`Admin ${email} created.`);
}
await mongoose.disconnect();
