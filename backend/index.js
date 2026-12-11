import http from 'node:http';

import mongoose from 'mongoose';

import app from './app.js';
import config from './config/env.js';
import { initSocket } from './socket/socket.js';
import connectDB from './utils/db.js';
import { logger } from './utils/logger.js';
import { closeRedis } from './utils/redis.js';

const server = http.createServer(app);
initSocket(server);

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    logger.error(
      `[server] Port ${config.port} is already in use. Stop the other process (maybe another terminal running the backend) or set a different PORT in .env.`,
    );
  } else {
    logger.error({ err: error }, '[server] Server error');
  }
  process.exit(1);
});

const start = async () => {
  try {
    await connectDB();
    server.listen(config.port, () => {
      logger.info(`[server] Listening on port ${config.port} (${config.nodeEnv})`);
    });
  } catch (error) {
    logger.error({ err: error }, '[server] Failed to start');
    process.exit(1);
  }
};

const shutdown = (signal) => {
  logger.info(`[server] ${signal} received, shutting down gracefully`);
  server.close(async () => {
    await Promise.all([mongoose.connection.close(), closeRedis()]);
    process.exit(0);
  });
  // Force exit if connections do not close in time.
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, '[server] Unhandled promise rejection');
});

start();
