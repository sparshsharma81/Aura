import multer from 'multer';
import config from '../config/env.js';

/** 404 for unknown API routes. */
export const notFoundHandler = (req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
};

/**
 * Central error handler. Express 5 forwards errors thrown (or promises
 * rejected) inside async route handlers here automatically.
 */
// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || err.status || 500;
  let message = err.message || 'Internal server error';

  if (err instanceof multer.MulterError) {
    statusCode = 400;
    message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'File is too large (photos up to 10 MB, videos up to 50 MB)'
        : err.code === 'LIMIT_FILE_COUNT'
          ? 'You can upload at most 10 files'
          : err.message;
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid id';
  } else if (err.name === 'ValidationError') {
    statusCode = 400;
  } else if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyValue || {})[0] || 'value';
    message = `That ${field} is already taken`;
  }

  if (statusCode >= 500) {
    (req.log || console).error({ err }, `Unhandled error in ${req.method} ${req.originalUrl}`);
    if (config.isProduction) message = 'Internal server error';
    // Lets users quote an id that finds the exact log line.
    return res.status(statusCode).json({ success: false, message, requestId: req.requestId });
  }

  res.status(statusCode).json({ success: false, message });
};
