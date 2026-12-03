import { Router } from 'express';
import authController from '../controllers/AuthController.js';
import { ensureGuestSession } from '../middlewares/session.js';
import { requireAuth, requireCsrf } from '../middlewares/auth.js';
import { loginLimiter, passwordLimiter } from '../middlewares/rateLimits.js';
import { validate } from '../middlewares/validate.js';
import AuthValidator from '../validators/AuthValidator.js';
import { asyncHandler } from '../middlewares/asyncHandler.js';

const router = Router();

router.get('/session', ensureGuestSession, asyncHandler(authController.session.bind(authController)));
router.post(
  '/login',
  loginLimiter,
  ensureGuestSession,
  requireCsrf,
  AuthValidator.login,
  validate,
  asyncHandler(authController.login.bind(authController))
);
router.post(
  '/logout',
  requireAuth,
  requireCsrf,
  asyncHandler(authController.logout.bind(authController))
);
router.post(
  '/password',
  requireAuth,
  requireCsrf,
  passwordLimiter,
  AuthValidator.changePassword,
  validate,
  asyncHandler(authController.changePassword.bind(authController))
);

export default router;
