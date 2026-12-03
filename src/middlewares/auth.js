import crypto from 'node:crypto';
import { ApiError } from '../utils/ApiError.js';
import { clearSessionCookie } from './session.js';
import sessionService from '../services/SessionService.js';

export function requireAuth(req, res, next) {
  if (!req.user) {
    return next(ApiError.unauthorized());
  }
  return next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return next(ApiError.unauthorized());
  if (req.user.role !== 'admin') return next(ApiError.forbidden());
  return next();
}

/**
 * Applique la protection CSRF à toutes les mutations API. Les lectures restent
 * libres afin que les pages puissent charger leurs données sans jeton.
 */
export function requireCsrfForMutation(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  return requireCsrf(req, res, next);
}

export function requireCsrf(req, res, next) {
  const provided = req.get('x-csrf-token');
  const expected = req.sessionRecord?.csrfToken;
  if (!provided || !expected) {
    return next(ApiError.forbidden('Jeton CSRF manquant ou invalide.'));
  }
  const providedBuffer = Buffer.from(String(provided));
  const expectedBuffer = Buffer.from(String(expected));
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    return next(ApiError.forbidden('Jeton CSRF invalide.'));
  }
  return next();
}

export async function logoutSession(req, res) {
  await sessionService.destroy(req.sessionRecord);
  clearSessionCookie(res);
  req.sessionRecord = null;
  req.sessionRawToken = null;
  req.user = null;
  req.csrfToken = null;
}
