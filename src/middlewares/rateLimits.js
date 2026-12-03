import rateLimit from 'express-rate-limit';

function jsonLimiter({ windowMs, limit, message, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message }
      });
    }
  });
}

export const generalApiLimiter = jsonLimiter({
  windowMs: 60 * 1000,
  limit: 600,
  message: 'Trop de requêtes. Patientez une minute avant de réessayer.'
});

export const loginLimiter = jsonLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: 'Trop de tentatives de connexion. Réessayez dans 15 minutes.'
});

export const passwordLimiter = jsonLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: 'Trop de tentatives de changement de mot de passe. Réessayez plus tard.'
});
