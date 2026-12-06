import { body, query } from 'express-validator';

const dateOnly = (field, optional = true) => {
  let chain = body(field);
  if (optional) chain = chain.optional({ values: 'null' });
  return chain
    .isString()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Date invalide (format AAAA-MM-JJ).');
};

const periodKeys = body('periodKeys')
  .optional()
  .isArray({ max: 200 })
  .withMessage('Liste de périodes invalide.');
const periodKeyItem = body('periodKeys.*')
  .optional()
  .isString()
  .isLength({ min: 1, max: 20 })
  .withMessage('Période invalide.');

export default class DeadlineExceptionValidator {
  static preview = [
    body('taxTypeId').isInt({ min: 1 }).withMessage('Taxe invalide.'),
    body('clientId').optional({ values: 'null' }).isInt({ min: 1 }),
    body('deadlineRuleId').optional({ values: 'null' }).isInt({ min: 1 }),
    periodKeys,
    periodKeyItem,
    dateOnly('originalDueDate'),
    dateOnly('newDueDate', false),
    dateOnly('effectiveFrom'),
    dateOnly('effectiveTo')
  ];

  static create = [
    body('taxTypeId').isInt({ min: 1 }).withMessage('Taxe invalide.'),
    body('clientId').optional({ values: 'null' }).isInt({ min: 1 }),
    body('deadlineRuleId').optional({ values: 'null' }).isInt({ min: 1 }),
    periodKeys,
    periodKeyItem,
    dateOnly('originalDueDate'),
    dateOnly('newDueDate', false),
    dateOnly('effectiveFrom'),
    dateOnly('effectiveTo'),
    body('reason')
      .trim()
      .isLength({ min: 1, max: 2000 })
      .withMessage('Le motif est obligatoire (2000 caractères maximum).'),
    body('sourceUrl').optional({ values: 'falsy' }).isLength({ max: 500 })
  ];

  static cancel = [
    body('reason').optional({ values: 'null' }).isLength({ max: 2000 })
  ];

  static list = [
    query('taxTypeId').optional().isInt({ min: 1 }),
    query('clientId').optional().isInt({ min: 1 }),
    query('status').optional().isIn(['active', 'cancelled'])
  ];
}
