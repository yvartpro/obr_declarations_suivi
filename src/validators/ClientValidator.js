import { body, query } from 'express-validator';
import { CLIENT_STATUS_VALUES } from '../domain/declarations.js';

const isoDate = (chain) =>
  chain
    .isString()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Date invalide (format AAAA-MM-JJ).');

const lifecycleFields = [
  body('registeredAt').optional().custom((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)).withMessage('Date invalide (format AAAA-MM-JJ).'),
  // `monitoringStartedAt` est le nom persistant ; `monitoringStartDate` reste
  // accepté comme alias lisible par les formulaires.
  body('monitoringStartedAt').optional().custom((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)).withMessage('Date invalide (format AAAA-MM-JJ).'),
  body('monitoringStartDate').optional().custom((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)).withMessage('Date invalide (format AAAA-MM-JJ).'),
  body('monitoringStartReason').optional({ values: 'falsy' }).isLength({ max: 2000 }),
  body('allowMonitoringBeforeRegistration').optional().isBoolean()
];

const taxFields = [
  body('taxCodes').optional().isArray().withMessage('Liste de taxes invalide.'),
  body('taxCodes.*').optional().isString().isLength({ min: 1, max: 16 })
];

export default class ClientValidator {
  static create = [
    body('name').trim().isLength({ min: 1, max: 190 }).withMessage('Nom obligatoire.'),
    body('registrationNumber')
      .trim()
      .isLength({ min: 1, max: 64 })
      .withMessage('Numéro OBR/extranet obligatoire.')
      .matches(/^[A-Za-z0-9._/-]+$/)
      .withMessage('Le numéro contient des caractères non autorisés.'),
    body('status').optional().isIn(CLIENT_STATUS_VALUES),
    ...lifecycleFields,
    body('notes').optional({ values: 'falsy' }).isLength({ max: 5000 }),
    ...taxFields,
    body('reason').optional({ values: 'falsy' }).isLength({ max: 2000 })
  ];

  static update = [
    body('name').optional().trim().isLength({ min: 1, max: 190 }).withMessage('Nom obligatoire.'),
    body('registrationNumber')
      .optional()
      .trim()
      .isLength({ min: 1, max: 64 })
      .matches(/^[A-Za-z0-9._/-]+$/)
      .withMessage('Numéro invalide.'),
    ...lifecycleFields,
    body('notes').optional({ values: 'falsy' }).isLength({ max: 5000 }),
    ...taxFields,
    body('reason').optional({ values: 'falsy' }).isLength({ max: 2000 })
  ];

  static status = [
    body('status').isIn(CLIENT_STATUS_VALUES).withMessage('Statut invalide.'),
    body('reason').optional({ values: 'falsy' }).isLength({ max: 2000 })
  ];

  static backfillPreview = [
    query('from').isString().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Date de début invalide.'),
    query('to').isString().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Date de fin invalide.'),
    query('taxTypeId').optional().isInt({ min: 1 })
  ];

  static backfill = [
    body('from').isString().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Date de début invalide.'),
    body('to').isString().matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('Date de fin invalide.'),
    body('taxTypeId').optional({ values: 'null' }).isInt({ min: 1 }),
    body('confirm').isBoolean().withMessage('Confirmation explicite requise.'),
    body('reason').optional({ values: 'falsy' }).isLength({ max: 2000 })
  ];
}

export { isoDate };
