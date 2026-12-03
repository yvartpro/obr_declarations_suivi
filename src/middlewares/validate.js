import { validationResult } from 'express-validator';
import { ApiError } from '../utils/ApiError.js';

export function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  const fields = {};
  for (const error of result.array()) {
    if (!fields[error.path]) fields[error.path] = error.msg;
  }
  return next(ApiError.unprocessable('Certains champs sont invalides.', fields));
}
