import { body } from 'express-validator';

export default class AuthValidator {
  static login = [
    body('email').trim().isEmail().withMessage('Adresse e-mail invalide.').normalizeEmail(),
    body('password').isString().isLength({ min: 1, max: 200 })
  ];

  static changePassword = [
    body('currentPassword').isString().isLength({ min: 1, max: 200 }),
    body('newPassword')
      .isString()
      .isLength({ min: 10, max: 200 })
      .withMessage('Le nouveau mot de passe doit contenir au moins 10 caractères.')
      .matches(/[A-Za-z]/)
      .withMessage('Le nouveau mot de passe doit contenir au moins une lettre.')
      .matches(/\d/)
      .withMessage('Le nouveau mot de passe doit contenir au moins un chiffre.')
  ];

  static updateProfile = [
    body('name').trim().isLength({ min: 2, max: 120 }).withMessage('Nom invalide.'),
    body('email').trim().isEmail().withMessage('Adresse e-mail invalide.').normalizeEmail()
  ];
}
