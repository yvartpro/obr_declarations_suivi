export function asyncHandler(handler) {
  return function wrappedAsyncHandler(req, res, next) {
    Promise.resolve(handler.call(this, req, res, next)).catch(next);
  };
}
