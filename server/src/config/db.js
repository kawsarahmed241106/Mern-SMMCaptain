import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';

mongoose.set('strictQuery', true);

export async function connectDatabase(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
  logger.info(`MongoDB connected (${mongoose.connection.name}).`);
  // Make sure every declared index exists (unique order numbers, payment tokens, queue keys…).
  await Promise.all(Object.values(mongoose.models).map(model => model.syncIndexes()));
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}
