import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { apiLimiter } from './middleware/rateLimits.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';
import publicRoutes from './routes/public.js';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import webhookRoutes from './routes/webhooks.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, '../../client/dist');

// Old static-site URLs that may still be bookmarked or in sent messages.
const LEGACY_REDIRECTS = {
  '/index.html': '/',
  '/payment-result.html': '/payment-result',
  '/track/index.html': '/track',
  '/admin/index.html': '/admin',
  '/admin/orders.html': '/admin/orders'
};

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.trustProxy);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
        // Admins can set any https logo image or direct video file URL.
        'img-src': ["'self'", 'data:', 'https:'],
        'media-src': ["'self'", 'https:'],
        'frame-src': ['https://www.youtube-nocookie.com', 'https://www.youtube.com'],
        'connect-src': ["'self'"],
        'form-action': ["'self'"],
        'upgrade-insecure-requests': env.isProduction ? [] : null
      }
    },
    crossOriginEmbedderPolicy: false,
    // YouTube embeds refuse to play (error 153) without a Referer; send only the origin cross-site.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  }));
  app.use(compression());
  if (env.corsOrigins.length) app.use('/api', cors({ origin: env.corsOrigins }));
  if (!env.isTest) app.use(morgan(env.isProduction ? 'combined' : 'dev'));

  // Provider webhooks read the raw body (signature checks), so they come before the JSON parser.
  app.use('/api/webhooks', apiLimiter, webhookRoutes);
  app.use('/api', express.json({ limit: '100kb' }), apiLimiter);
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' });
  });
  app.use('/api', publicRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', notFoundHandler);

  app.use((req, res, next) => {
    const target = LEGACY_REDIRECTS[req.path];
    if (!target || !['GET', 'HEAD'].includes(req.method)) return next();
    const query = req.originalUrl.slice(req.path.length);
    res.redirect(301, target + query);
  });

  if (env.serveClient && fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, {
      index: false,
      setHeaders(res, filePath) {
        // Vite fingerprints assets, so they can be cached forever.
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
      }
    }));
    // Single-page app fallbacks: /admin/* -> admin app, everything else -> public site.
    app.use((req, res, next) => {
      if (!['GET', 'HEAD'].includes(req.method) || !req.accepts('html')) return next();
      const isAdmin = req.path === '/admin' || req.path.startsWith('/admin/');
      res.set('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDist, isAdmin ? 'admin/index.html' : 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
