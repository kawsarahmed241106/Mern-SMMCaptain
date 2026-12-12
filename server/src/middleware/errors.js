import { logger } from '../utils/logger.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `No API route for ${req.method} ${req.originalUrl}.` });
}

// Express 5 forwards rejected promises here, so route handlers can simply throw.
// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, _next) {
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request body.' });
  if (error?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  if (error?.name === 'ValidationError') return res.status(400).json({ error: error.message });

  const status = Number.isInteger(error?.status) ? error.status : 500;
  if (status >= 500) logger.error(`${req.method} ${req.originalUrl}:`, error);
  res.status(status).json({
    error: error?.expose || status < 500 ? error.message : 'Something went wrong. Please try again.'
  });
}
