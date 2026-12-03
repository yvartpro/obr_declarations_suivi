import { body } from 'express-validator';
import { CLIENT_STATUS_VALUES } from '../domain/declarations.js';

const isoDate = (chain) =>
  chain
    .isString()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Date invalide (format AAAA-MM-JJ).');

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
    body('registeredAt').optional().custom((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)),
    body('notes').optional({ values: 'falsy' }).isLength({ max: 5000 }),
    body('taxCodes').optional().isArray().withMessage('Liste de taxes invalide.'),
    body('taxCodes.*').optional().isString().isLength({ min: 1, max: 16 })
  ];

  static update = [
    body('name')
      .optional()
      .trim()
      .isLength({ min: 1, max: 190 })
      .withMessage('Nom obligatoire.'),
    body('registrationNumber')
      .optional()
      .trim()
      .isLength({ min: 1, max: 64 })
      .matches(/^[A-Za-z0-9._/-]+$/)
      .withMessage('Numéro invalide.'),
    body('registeredAt')
      .optional()
      .custom((value) => /^\d{4}-\d{2}-\d{2}$/.test(value))
      .withMessage('Date invalide (format AAAA-MM-JJ).'),
    body('notes').optional({ values: 'falsy' }).isLength({ max: 5000 }),
    body('taxCodes').optional().isArray(),
    body('taxCodes.*').optional().isString().isLength({ min: 1, max: 16 })
  ];

  static status = [body('status').isIn(CLIENT_STATUS_VALUES).withMessage('Statut invalide.')];
}

export { isoDate };
