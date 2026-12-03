import { Router } from 'express';
import declarationController from '../controllers/DeclarationController.js';
import DeclarationValidator from '../validators/DeclarationValidator.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../middlewares/asyncHandler.js';

const router = Router();
const c = declarationController;

router.get('/export', asyncHandler(c.export.bind(c)));
router.get(
  '/available-periods',
  DeclarationValidator.availablePeriods,
  validate,
  asyncHandler(c.availablePeriods.bind(c))
);
router.get('/', asyncHandler(c.index.bind(c)));
router.post(
  '/',
  DeclarationValidator.create,
  validate,
  asyncHandler(c.store.bind(c))
);
router.get('/:id', asyncHandler(c.show.bind(c)));
router.patch(
  '/:id/status',
  DeclarationValidator.status,
  validate,
  asyncHandler(c.status.bind(c))
);
router.patch(
  '/:id',
  DeclarationValidator.update,
  validate,
  asyncHandler(c.update.bind(c))
);

export default router;
