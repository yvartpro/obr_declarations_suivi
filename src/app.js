import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { sequelize } from './database/index.js';
import sessionService from './services/SessionService.js';
import apiRoutes from './routes/index.js';
import authRoutes from './routes/authRoutes.js';
import clientRoutes from './routes/clientRoutes.js';
import declarationRoutes from './routes/declarationRoutes.js';
import { loadSession } from './middlewares/session.js';
import { requireAuth, requireCsrfForMutation } from './middlewares/auth.js';
import { generalApiLimiter } from './middlewares/rateLimits.js';
import { sendError } from './utils/responses.js';
import { ApiError } from './utils/ApiError.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '..', 'public');

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (env.trustProxy > 0) app.set('trust proxy', env.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: env.isProduction ? [] : null
        }
      },
      hsts: env.isProduction ? { maxAge: 31536000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'no-referrer' }
    })
  );

  app.use(cookieParser(env.session.cookieSecret));
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Protège le HTML des pages applicatives côté serveur. Les API restent
  // protégées indépendamment : aucune sécurité ne repose sur le frontend.
  app.use('/pages', async (req, res, next) => {
    try {
      const raw = req.signedCookies?.[env.session.cookieName];
      const session = raw ? await sessionService.resolve(raw) : null;
      if (!session?.user) {
        return res.redirect(`/index.html?next=${encodeURIComponent(req.originalUrl)}`);
      }
      return next();
    } catch (error) {
      return next(error);
    }
  });

  app.use(
    express.static(publicDir, {
      extensions: ['html'],
      index: 'index.html',
      etag: true,
      maxAge: env.isProduction ? '1h' : 0,
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-store');
      }
    })
  );

  app.get('/api/health', async (req, res) => {
    try {
      await sequelize.query('SELECT 1');
      return res.json({ success: true, data: { status: 'ok' } });
    } catch {
      return res
        .status(503)
        .json({ success: false, error: { code: 'DB_UNAVAILABLE', message: 'Base indisponible.' } });
    }
  });

  app.use('/api', generalApiLimiter);
  app.use('/api', loadSession);
  app.use('/api', requireCsrfForMutation);
  app.use('/api/auth', authRoutes);
  app.use('/api', requireAuth);
  app.use('/api', apiRoutes);
  app.use('/api/clients', clientRoutes);
  app.use('/api/declarations', declarationRoutes);

  app.use('/api', (req, res) => {
    return sendError(res, {
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Ressource API introuvable.'
    });
  });

  app.get('/index.html', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((req, res) => {
    if (req.accepts('html')) {
      return res.status(404).sendFile(path.join(publicDir, '404.html'));
    }
    return sendError(res, { statusCode: 404, code: 'NOT_FOUND', message: 'Page introuvable.' });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ApiError) {
      return sendError(res, {
        statusCode: error.statusCode,
        code: error.code,
        message: error.message,
        details: error.details
      });
    }
    if (error?.name === 'SequelizeUniqueConstraintError') {
      return sendError(res, {
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cette valeur existe déjà.',
        details: error.fields
      });
    }
    if (error?.name === 'SequelizeValidationError') {
      return sendError(res, {
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: 'Données invalides.',
        details: error.errors.map((item) => ({ field: item.path, message: item.message }))
      });
    }
    if (error?.type === 'entity.too.large') {
      return sendError(res, {
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Requête trop volumineuse.'
      });
    }
    if (error instanceof SyntaxError && 'body' in error) {
      return sendError(res, {
        statusCode: 400,
        code: 'INVALID_JSON',
        message: 'Corps de requête JSON invalide.'
      });
    }

    if (!env.isTest) console.error(error);
    return sendError(res, {
      statusCode: 500,
      code: 'SERVER_ERROR',
      message: 'Une erreur interne est survenue.'
    });
  });

  return app;
}

export default createApp;
