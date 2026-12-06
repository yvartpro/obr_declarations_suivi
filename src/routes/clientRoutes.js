import { Router } from 'express';
import clientController from '../controllers/ClientController.js';
import ClientValidator from '../validators/ClientValidator.js';
import { requireAdmin } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../middlewares/asyncHandler.js';

const router = Router();
const c = clientController;

router.get('/', asyncHandler(c.index.bind(c)));
router.post(
  '/',
  ClientValidator.create,
  validate,
  asyncHandler(c.store.bind(c))
);
router.get(
  '/:id/backfill/preview',
  requireAdmin,
  ClientValidator.backfillPreview,
  validate,
  asyncHandler(c.backfillPreview.bind(c))
);
router.post(
  '/:id/backfill',
  requireAdmin,
  ClientValidator.backfill,
  validate,
  asyncHandler(c.backfill.bind(c))
);
router.get('/:id', asyncHandler(c.show.bind(c)));
router.patch(
  '/:id',
  ClientValidator.update,
  validate,
  asyncHandler(c.update.bind(c))
);
router.patch(
  '/:id/status',
  ClientValidator.status,
  validate,
  asyncHandler(c.status.bind(c))
);

export default router;
