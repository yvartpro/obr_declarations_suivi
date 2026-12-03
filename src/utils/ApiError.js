export class ApiError extends Error {
  constructor(statusCode, message, code = 'REQUEST_ERROR', details = null) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static badRequest(message, details = null) {
    return new ApiError(400, message, 'BAD_REQUEST', details);
  }

  static unauthorized(message = 'Authentification requise.') {
    return new ApiError(401, message, 'UNAUTHORIZED');
  }

  static forbidden(message = 'Accès refusé.') {
    return new ApiError(403, message, 'FORBIDDEN');
  }

  static notFound(message = 'Ressource introuvable.') {
    return new ApiError(404, message, 'NOT_FOUND');
  }

  static conflict(message, details = null) {
    return new ApiError(409, message, 'CONFLICT', details);
  }

  static unprocessable(message, details = null) {
    return new ApiError(422, message, 'VALIDATION_ERROR', details);
  }

  static tooMany(message = 'Trop de tentatives. Réessayez plus tard.') {
    return new ApiError(429, message, 'RATE_LIMITED');
  }
}
