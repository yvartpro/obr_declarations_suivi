import { body } from 'express-validator';
import {
  TAX_FREQUENCIES,
  TAX_VERIFICATION_STATUSES
} from '../services/TaxTypeService.js';

const optionalUrl = (chain) =>
  chain
    .optional({ values: 'falsy' })
    .isString()
    .isLength({ max: 500 })
    .withMessage('URL trop longue.')
    .custom((value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol);
      } catch {
        return false;
      }
    })
    .withMessage('URL invalide (http ou https attendu).');

const freq = body('frequency')
  .optional()
  .isIn(TAX_FREQUENCIES)
  .withMessage('Périodicité invalide.');

const verification = body('verificationStatus')
  .optional()
  .isIn(TAX_VERIFICATION_STATUSES)
  .withMessage('Statut de vérification invalide.');

const sortOrder = body('sortOrder')
  .optional()
  .isInt({ min: 0, max: 100000 })
  .withMessage('Ordre d’affichage invalide.');

const status = body('status')
  .optional()
  .isIn(['active', 'inactive', 'archived'])
  .withMessage('Statut de taxe invalide.');

export default class TaxTypeValidator {
  static create = [
    body('code')
      .trim()
      .isLength({ min: 1, max: 16 })
      .withMessage('Code obligatoire (16 caractères maximum).')
      .matches(/^[A-Za-z0-9_-]+$/)
      .withMessage('Le code ne peut contenir que lettres, chiffres, tirets et underscores.'),
    body('label').trim().isLength({ min: 1, max: 80 }).withMessage('Libellé obligatoire.'),
    body('description')
      .trim()
      .isLength({ min: 1, max: 5000 })
      .withMessage('Description obligatoire.'),
    freq,
    body('deadlineSummary')
      .trim()
      .isLength({ min: 1, max: 255 })
      .withMessage('Résumé d’échéance obligatoire.'),
    body('notes').optional({ values: 'null' }).isLength({ max: 5000 }),
    verification,
    optionalUrl(body('sourceUrl')),
    body('sourceDescription').optional({ values: 'null' }).isLength({ max: 2000 }),
    body('paymentRequired').optional().isBoolean().toBoolean(),
    sortOrder,
    body('isActive').optional().isBoolean().toBoolean(),
    body('reason').optional({ values: 'null' }).isLength({ max: 2000 })
  ];

  static update = [
    body('code')
      .optional()
      .trim()
      .isLength({ min: 1, max: 16 })
      .matches(/^[A-Za-z0-9_-]+$/)
      .withMessage('Code de taxe invalide.'),
    body('label').optional().trim().isLength({ min: 1, max: 80 }),
    body('description').optional().trim().isLength({ min: 1, max: 5000 }),
    freq,
    body('deadlineSummary').optional().trim().isLength({ min: 1, max: 255 }),
    body('notes').optional({ values: 'null' }).isLength({ max: 5000 }),
    verification,
    optionalUrl(body('sourceUrl')),
    body('sourceDescription').optional({ values: 'null' }).isLength({ max: 2000 }),
    body('paymentRequired').optional().isBoolean().toBoolean(),
    sortOrder,
    body('isActive').optional().isBoolean().toBoolean(),
    status,
    body('reason').optional({ values: 'null' }).isLength({ max: 2000 })
  ];

  static remove = [body('reason').optional({ values: 'null' }).isLength({ max: 2000 })];
}
