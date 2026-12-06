import { Router } from 'express';
import dashboardController from '../controllers/DashboardController.js';
import calendarController from '../controllers/CalendarController.js';
import reportController from '../controllers/ReportController.js';
import taxRulesController from '../controllers/TaxRulesController.js';
import taxTypeController from '../controllers/TaxTypeController.js';
import taxScheduleController from '../controllers/TaxScheduleController.js';
import deadlineExceptionController from '../controllers/DeadlineExceptionController.js';
import settingsController from '../controllers/SettingsController.js';
import SettingValidator from '../validators/SettingValidator.js';
import TaxTypeValidator from '../validators/TaxTypeValidator.js';
import TaxScheduleValidator from '../validators/TaxScheduleValidator.js';
import DeadlineExceptionValidator from '../validators/DeadlineExceptionValidator.js';
import { requireAdmin } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../middlewares/asyncHandler.js';

const router = Router();
const bind = (controller, method) => asyncHandler(controller[method].bind(controller));

router.get('/dashboard', bind(dashboardController, 'index'));
router.get('/calendar', bind(calendarController, 'index'));
router.get('/reports/summary', bind(reportController, 'summary'));
router.get('/reports/export/:type', bind(reportController, 'export'));
router.get('/tax-rules', bind(taxRulesController, 'index'));

// Types de taxe (catalogue piloté par la base)
router.get('/tax-types', bind(taxTypeController, 'index'));
router.get('/tax-types/:id', bind(taxTypeController, 'show'));
router.post('/tax-types', requireAdmin, TaxTypeValidator.create, validate, bind(taxTypeController, 'store'));
router.patch('/tax-types/:id', requireAdmin, TaxTypeValidator.update, validate, bind(taxTypeController, 'update'));
router.delete('/tax-types/:id', requireAdmin, TaxTypeValidator.remove, validate, bind(taxTypeController, 'destroy'));
router.post('/tax-types/:id/archive', requireAdmin, TaxTypeValidator.remove, validate, bind(taxTypeController, 'archive'));

// Plannings fiscaux configurables
router.get('/tax-schedules', bind(taxScheduleController, 'index'));
router.post('/tax-schedules/preview', requireAdmin, TaxScheduleValidator.preview, validate, bind(taxScheduleController, 'previewDefinition'));
router.get('/tax-schedules/:id', bind(taxScheduleController, 'show'));
router.post('/tax-schedules', requireAdmin, TaxScheduleValidator.create, validate, bind(taxScheduleController, 'store'));
router.patch('/tax-schedules/:id', requireAdmin, TaxScheduleValidator.update, validate, bind(taxScheduleController, 'update'));
router.delete('/tax-schedules/:id', requireAdmin, TaxScheduleValidator.remove, validate, bind(taxScheduleController, 'destroy'));
router.post('/tax-schedules/:id/archive', requireAdmin, TaxScheduleValidator.remove, validate, bind(taxScheduleController, 'archive'));
router.get('/tax-schedules/:id/preview', bind(taxScheduleController, 'preview'));
router.post('/tax-schedules/:id/apply', requireAdmin, TaxScheduleValidator.apply, validate, bind(taxScheduleController, 'apply'));

// Prorogations exceptionnelles (communiqués OBR)
router.get('/deadline-exceptions', DeadlineExceptionValidator.list, validate, bind(deadlineExceptionController, 'index'));
router.post('/deadline-exceptions/preview', requireAdmin, DeadlineExceptionValidator.preview, validate, bind(deadlineExceptionController, 'preview'));
router.get('/deadline-exceptions/:id', bind(deadlineExceptionController, 'show'));
router.post('/deadline-exceptions', requireAdmin, DeadlineExceptionValidator.create, validate, bind(deadlineExceptionController, 'store'));
router.post('/deadline-exceptions/:id/cancel', requireAdmin, DeadlineExceptionValidator.cancel, validate, bind(deadlineExceptionController, 'cancel'));

router.get('/settings', bind(settingsController, 'index'));
router.patch('/settings', requireAdmin, SettingValidator.update, validate, bind(settingsController, 'update'));
router.post('/settings/schedule', requireAdmin, SettingValidator.generateSchedule, validate, bind(settingsController, 'generateSchedule'));
router.get('/settings/activity', requireAdmin, bind(settingsController, 'activity'));

export default router;
