import mongoose from 'mongoose';
import config from '../config/env.js';
import { logger } from './logger.js';

/**
 * Connects to MongoDB. Throws if the initial connection fails so the
 * process can exit instead of serving requests without a database.
 */
const connectDB = async () => {
  mongoose.connection.on('disconnected', () => logger.warn('[db] MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('[db] MongoDB reconnected'));

  await mongoose.connect(config.mongoUrl);
  logger.info('[db] MongoDB connected');
};

export default connectDB;
