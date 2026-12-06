import { body } from 'express-validator';
import { SCHEDULE_TYPE_VALUES } from '../domain/schedules.js';
import { TAX_VERIFICATION_STATUSES } from '../services/TaxTypeService.js';

const dateOnly = (field, { optional = true } = {}) => {
  let chain = body(field);
  if (optional) chain = chain.optional({ values: 'null' });
  return chain
    .isString()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Date invalide (format AAAA-MM-JJ).');
};

const scheduleType = body('scheduleType')
  .optional()
  .isIn(SCHEDULE_TYPE_VALUES)
  .withMessage('Type de planning invalide.');

const config = body('config')
  .optional()
  .custom((value) => value && typeof value === 'object' && !Array.isArray(value))
  .withMessage('Configuration de planning invalide.');

const years = body('years')
  .optional()
  .isArray({ max: 20 })
  .withMessage('Liste d’années invalide.');
const yearItem = body('years.*')
  .optional()
  .isInt({ min: 2000, max: 2200 })
  .withMessage('Année invalide.');

const verification = body('verificationStatus')
  .optional()
  .isIn(TAX_VERIFICATION_STATUSES)
  .withMessage('Statut de vérification invalide.');

export default class TaxScheduleValidator {
  static create = [
    body('taxTypeId').isInt({ min: 1 }).withMessage('Taxe invalide.'),
    body('name').optional().trim().isLength({ min: 1, max: 120 }),
    body('scheduleType')
      .isIn(SCHEDULE_TYPE_VALUES)
      .withMessage('Type de planning invalide.'),
    body('frequency')
      .optional()
      .isIn(['monthly', 'quarterly', 'annual', 'provisional', 'none'])
      .withMessage('Périodicité invalide.'),
    body('config')
      .custom((value) => value && typeof value === 'object' && !Array.isArray(value))
      .withMessage('Configuration de planning obligatoire.'),
    dateOnly('effectiveFrom', { optional: false }),
    dateOnly('effectiveTo'),
    verification,
    body('sourceUrl').optional({ values: 'falsy' }).isLength({ max: 500 }),
    body('sourceDescription').optional({ values: 'null' }).isLength({ max: 2000 }),
    body('notes').optional({ values: 'null' }).isLength({ max: 5000 }),
    body('isActive').optional().isBoolean().toBoolean(),
    body('reason').optional({ values: 'null' }).isLength({ max: 2000 })
  ];

  static update = [
    body('name').optional().trim().isLength({ min: 1, max: 120 }),
    scheduleType,
    body('frequency')
      .optional()
      .isIn(['monthly', 'quarterly', 'annual', 'provisional', 'none']),
    config,
    dateOnly('effectiveFrom'),
    dateOnly('effectiveTo'),
    verification,
    body('sourceUrl').optional({ values: 'falsy' }).isLength({ max: 500 }),
    body('sourceDescription').optional({ values: 'null' }).isLength({ max: 2000 }),
    body('notes').optional({ values: 'null' }).isLength({ max: 5000 }),
    body('isActive').optional().isBoolean().toBoolean(),
    body('status')
      .optional()
      .isIn(['active', 'inactive', 'archived'])
      .withMessage('Statut de planning invalide.'),
    body('reason').optional({ values: 'null' }).isLength({ max: 2000 })
  ];

  static preview = [
    body('taxTypeId').isInt({ min: 1 }).withMessage('Taxe invalide.'),
    body('scheduleType')
      .isIn(SCHEDULE_TYPE_VALUES)
      .withMessage('Type de planning invalide.'),
    body('config')
      .optional()
      .custom((value) => value && typeof value === 'object' && !Array.isArray(value))
      .withMessage('Configuration invalide.'),
    dateOnly('effectiveFrom'),
    dateOnly('effectiveTo'),
    years,
    yearItem
  ];

  static apply = [
    years,
    yearItem,
    body('confirm').isBoolean().withMessage('Confirmation requise.'),
    body('reason').optional({ values: 'null' }).isLength({ max: 2000 })
  ];

  static remove = [body('reason').optional({ values: 'null' }).isLength({ max: 2000 })];
}
