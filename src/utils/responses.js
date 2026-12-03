export function sendSuccess(res, data, meta = undefined, statusCode = 200) {
  const payload = { success: true, data };
  if (meta !== undefined) payload.meta = meta;
  return res.status(statusCode).json(payload);
}

export function sendError(res, { statusCode = 500, code = 'SERVER_ERROR', message, details }) {
  const payload = {
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {})
    }
  };
  return res.status(statusCode).json(payload);
}
