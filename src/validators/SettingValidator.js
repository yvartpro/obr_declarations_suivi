import { body } from 'express-validator';

export default class SettingValidator {
  static update = [
    body('monitoringStartDate')
      .optional()
      .isString()
      .matches(/^\d{4}-\d{2}-\d{2}$/)
      .withMessage('Date de début du suivi invalide.'),
    body('name').optional().trim().isLength({ min: 2, max: 120 }),
    body('email').optional().trim().isEmail().normalizeEmail()
  ];

  static generateSchedule = [
    body('year').isInt({ min: 2000, max: 2200 }).withMessage('Année invalide.')
  ];
}
