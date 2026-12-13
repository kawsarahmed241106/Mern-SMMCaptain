// Central, validated access to environment variables.
// Values come from the process environment, then the .env file in the project root
// (next to the root package.json) if it exists. Variables already set, e.g. in the
// hosting panel, are never overridden.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ENV_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env');
if (process.env.NODE_ENV !== 'test' && fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const toInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const trimSlash = value => String(value || '').trim().replace(/\/+$/, '');

const nodeEnv = process.env.NODE_ENV || 'development';

export const env = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: toInt(process.env.PORT, 5000),
  mongoUri: process.env.MONGODB_URI || '',

  // Public URL of the website. Used in payment redirect links.
  publicSiteUrl: trimSlash(process.env.PUBLIC_SITE_URL) || 'https://smmcaptain.xyz',
  // Extra browser origins allowed to call the API (comma separated). Same-origin needs nothing.
  corsOrigins: String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean),

  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  // Encrypts WhatsApp API credentials stored in MongoDB. Changing it makes saved credentials unreadable.
  credentialsKey: process.env.CREDENTIALS_ENCRYPTION_KEY || '',

  uddoktapay: {
    baseUrl: trimSlash(process.env.UDDOKTAPAY_BASE_URL) || 'https://smmcaptain.paymently.io',
    apiKey: String(process.env.UDDOKTAPAY_API_KEY || '').trim(),
    billingEmail: String(process.env.UDDOKTAPAY_BILLING_EMAIL || '').trim().toLowerCase()
  },

  // How often the background worker checks for due messages and finished campaigns.
  schedulerIntervalMs: Math.max(2000, toInt(process.env.SCHEDULER_INTERVAL_MS, 10000)),
  schedulerEnabled: process.env.SCHEDULER_ENABLED !== 'false',

  // Serve the built React client from client/dist (single-server deployment).
  serveClient: process.env.SERVE_CLIENT !== 'false',
  trustProxy: process.env.TRUST_PROXY || 'loopback'
};

export function assertRequiredEnv() {
  const missing = [];
  if (!env.mongoUri) missing.push('MONGODB_URI');
  if (!env.jwtSecret) missing.push('JWT_SECRET');
  if (!env.credentialsKey) missing.push('CREDENTIALS_ENCRYPTION_KEY');
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}. Create .env in the project root (next to package.json) and fill it in.`);
  }
  if (env.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters long.');
  }
  if (env.credentialsKey.length < 32) {
    throw new Error('CREDENTIALS_ENCRYPTION_KEY must be at least 32 characters long.');
  }
}
