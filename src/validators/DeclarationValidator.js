import { body, query } from 'express-validator';
import { DECLARATION_STATUS_VALUES } from '../domain/declarations.js';

const dateOnly = (field, optional = true) => {
  let chain = body(field);
  if (optional) chain = chain.optional({ values: 'null' });
  return chain
    .isString()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Date invalide (format AAAA-MM-JJ).');
};

export default class DeclarationValidator {
  static status = [
    body('status').isIn(DECLARATION_STATUS_VALUES).withMessage('Statut invalide.'),
    dateOnly('declaredAt'),
    dateOnly('paidAt'),
    body('notes').optional({ values: 'null' }).isLength({ max: 5000 })
  ];

  static update = [
    body('notes').optional({ values: 'null' }).isLength({ max: 5000 }),
    dateOnly('declaredAt'),
    dateOnly('paidAt')
  ];

  static create = [
    body('clientId').isInt({ min: 1 }).withMessage('Client invalide.'),
    body('taxTypeId').isInt({ min: 1 }).withMessage('Taxe invalide.'),
    body('periodKey').trim().isLength({ min: 1, max: 20 }).withMessage('Période invalide.'),
    body('notes').optional({ values: 'falsy' }).isLength({ max: 5000 })
  ];

  static availablePeriods = [
    query('clientId').isInt({ min: 1 }).withMessage('Client invalide.'),
    query('taxTypeId').isInt({ min: 1 }).withMessage('Taxe invalide.')
  ];
}
