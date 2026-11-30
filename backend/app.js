import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import morgan from 'morgan';

import config from './config/env.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { apiLimiter } from './middlewares/rateLimit.js';
import callRoute from './routes/call.route.js';
import exploreRoute from './routes/explore.route.js';
import messageRoute from './routes/message.route.js';
import notificationRoute from './routes/notification.route.js';
import postRoute from './routes/post.route.js';
import safetyRoute from './routes/safety.route.js';
import securityRoute from './routes/security.route.js';
import storyRoute from './routes/story.route.js';
import userRoute from './routes/user.route.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistPath = path.resolve(__dirname, '../frontend/dist');
const clientIndexPath = path.join(clientDistPath, 'index.html');

const app = express();

// Render (and most PaaS hosts) sit behind a proxy; needed for correct client IPs and secure cookies.
if (config.isProduction) app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'media-src': ["'self'", 'blob:', 'https:'],
        'connect-src': ["'self'", 'https:', 'wss:', ...(config.isProduction ? [] : ['ws:', 'http:'])],
        'upgrade-insecure-requests': config.isProduction ? [] : null,
      },
    },
  }),
);
// Calls need the camera/microphone: allow them for this site only, never for embedded third parties.
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  next();
});
app.use(cors({ origin: config.corsOrigins, credentials: true }));
app.use(compression());
app.use(morgan(config.isProduction ? 'combined' : 'dev'));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// API
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: Math.round(process.uptime()),
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  });
});

app.use('/api', apiLimiter);
app.use('/api/v1/user', userRoute);
app.use('/api/v1/post', postRoute);
app.use('/api/v1/message', messageRoute);
app.use('/api/v1/security', securityRoute);
app.use('/api/v1/explore', exploreRoute);
app.use('/api/v1/call', callRoute);
app.use('/api/v1/story', storyRoute);
app.use('/api/v1/notifications', notificationRoute);
app.use('/api/v1/safety', safetyRoute);
app.use('/api', notFoundHandler);

// Frontend (production build). In development the Vite dev server serves the UI.
if (fs.existsSync(clientIndexPath)) {
  app.use(express.static(clientDistPath, { maxAge: config.isProduction ? '1d' : 0, index: false }));
  // SPA fallback for client-side routes; paths that look like files (have an extension) 404 instead.
  app.get(/^[^.]*$/, (req, res) => res.sendFile(clientIndexPath));
} else {
  app.get('/', (req, res) =>
    res.status(200).json({ message: 'Aura API is running. Build the frontend to serve the UI from here.' }),
  );
}

app.use(errorHandler);

export default app;
