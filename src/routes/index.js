import { Router } from 'express';
import dashboardController from '../controllers/DashboardController.js';
import calendarController from '../controllers/CalendarController.js';
import reportController from '../controllers/ReportController.js';
import taxRulesController from '../controllers/TaxRulesController.js';
import taxTypeController from '../controllers/TaxTypeController.js';
import settingsController from '../controllers/SettingsController.js';
import SettingValidator from '../validators/SettingValidator.js';
import { requireAdmin } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../middlewares/asyncHandler.js';

const router = Router();

router.get(
  '/dashboard',
  asyncHandler(dashboardController.index.bind(dashboardController))
);
router.get('/calendar', asyncHandler(calendarController.index.bind(calendarController)));
router.get('/reports/summary', asyncHandler(reportController.summary.bind(reportController)));
router.get(
  '/reports/export/:type',
  asyncHandler(reportController.export.bind(reportController))
);
router.get('/tax-rules', asyncHandler(taxRulesController.index.bind(taxRulesController)));
router.get('/tax-types', asyncHandler(taxTypeController.index.bind(taxTypeController)));

router.get('/settings', asyncHandler(settingsController.index.bind(settingsController)));
router.patch(
  '/settings',
  requireAdmin,
  SettingValidator.update,
  validate,
  asyncHandler(settingsController.update.bind(settingsController))
);
router.post(
  '/settings/schedule',
  requireAdmin,
  SettingValidator.generateSchedule,
  validate,
  asyncHandler(settingsController.generateSchedule.bind(settingsController))
);
router.get(
  '/settings/activity',
  requireAdmin,
  asyncHandler(settingsController.activity.bind(settingsController))
);

export default router;
