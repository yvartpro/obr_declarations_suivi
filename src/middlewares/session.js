import { env } from '../config/env.js';
import sessionService from '../services/SessionService.js';

const cookieOptions = {
  httpOnly: true,
  secure: env.isProduction,
  sameSite: 'lax',
  path: '/'
};

export function setSessionCookie(res, rawToken, expiresAt) {
  res.cookie(env.session.cookieName, rawToken, {
    ...cookieOptions,
    signed: true,
    maxAge: Math.max(0, expiresAt.getTime() - Date.now())
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(env.session.cookieName, { ...cookieOptions, signed: true });
}

export function getRawSessionToken(req) {
  return req.signedCookies?.[env.session.cookieName] || null;
}

export async function loadSession(req, res, next) {
  try {
    const rawToken = getRawSessionToken(req);
    if (!rawToken) return next();

    const session = await sessionService.resolve(rawToken);
    if (!session) {
      clearSessionCookie(res);
      return next();
    }

    req.sessionRecord = session;
    req.sessionRawToken = rawToken;
    req.user = session.user || null;
    req.csrfToken = session.csrfToken;
    await sessionService.touch(session);
    return next();
  } catch (error) {
    return next(error);
  }
}

export async function ensureGuestSession(req, res, next) {
  try {
    if (req.sessionRecord) return next();

    const { session, rawToken } = await sessionService.create({
      userId: null,
      userAgent: req.get('user-agent'),
      ipAddress: req.ip
    });
    req.sessionRecord = session;
    req.sessionRawToken = rawToken;
    req.user = null;
    req.csrfToken = session.csrfToken;
    setSessionCookie(res, rawToken, session.expiresAt);
    return next();
  } catch (error) {
    return next(error);
  }
}

export async function startAuthenticatedSession(req, res, user) {
  const { session, rawToken } = await sessionService.rotate(req.sessionRecord, {
    userId: user.id,
    userAgent: req.get('user-agent'),
    ipAddress: req.ip
  });
  req.sessionRecord = session;
  req.sessionRawToken = rawToken;
  req.user = user;
  req.csrfToken = session.csrfToken;
  setSessionCookie(res, rawToken, session.expiresAt);
  return session;
}
