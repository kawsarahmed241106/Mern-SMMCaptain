// Shared test setup: an in-memory MongoDB, test env vars, and a fake fetch for UddoktaPay.
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
process.env.CREDENTIALS_ENCRYPTION_KEY = 'test-credentials-key-that-is-32-chars-or-more';
process.env.UDDOKTAPAY_API_KEY = 'test-gateway-key';
process.env.UDDOKTAPAY_BILLING_EMAIL = 'billing@example.com';
process.env.UDDOKTAPAY_BASE_URL = 'https://gateway.paymently.io';
process.env.PUBLIC_SITE_URL = 'https://smmcaptain.test';
process.env.SERVE_CLIENT = 'false';
process.env.SCHEDULER_ENABLED = 'false';

let mongo;

export const fakeFetch = {
  calls: [],
  // Replies for gateway paths; tests set these per case.
  responses: {},
  install() {
    globalThis.fetch = async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : null;
      fakeFetch.calls.push({ url: String(url), body, headers: init.headers ?? {} });
      const path = new URL(url).pathname;
      const reply = fakeFetch.responses[path] ?? { status: 200, json: { ok: true } };
      const json = typeof reply.json === 'function' ? reply.json(body) : reply.json;
      return new Response(JSON.stringify(json), { status: reply.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    };
  },
  reset() {
    fakeFetch.calls = [];
    fakeFetch.responses = {};
  },
  callsTo(path) {
    return fakeFetch.calls.filter(call => new URL(call.url).pathname === path);
  }
};

export async function startTestServer() {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  fakeFetch.install();
  const { connectDatabase } = await import('../src/config/db.js');
  const { ensureSettingsDocument } = await import('../src/services/settingsService.js');
  const { createApp } = await import('../src/app.js');
  await connectDatabase(mongo.getUri());
  await ensureSettingsDocument();
  return createApp();
}

export async function stopTestServer() {
  const { disconnectDatabase } = await import('../src/config/db.js');
  await disconnectDatabase();
  await mongo?.stop();
}

export async function clearCollections() {
  const mongoose = (await import('mongoose')).default;
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.filter(c => c.collectionName !== 'site_settings').map(c => c.deleteMany({})));
  fakeFetch.reset();
}

export async function createAdmin(email = 'admin@example.com', password = 'correct horse battery') {
  const { AdminUser } = await import('../src/models/index.js');
  await AdminUser.deleteMany({});
  return AdminUser.create({ email, passwordHash: await AdminUser.hashPassword(password) });
}

