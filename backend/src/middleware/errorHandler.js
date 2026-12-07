export function errorHandler(error, _request, response, _next) {
  if (error?.name === 'ValidationError' && error.errors) {
    const details = Object.fromEntries(
      Object.entries(error.errors).map(([field, item]) => [field, [item.message]]),
    );
    return response.status(400).json({ status: 'error', message: 'Database validation failed.', details });
  }

  if (error?.name === 'CastError') {
    return response.status(400).json({ status: 'error', message: `Invalid value for ${error.path ?? 'identifier'}.` });
  }

  if (error?.code === 11000) {
    const duplicateFields = Object.keys(error.keyPattern ?? error.keyValue ?? {});
    const fieldLabel = duplicateFields.length ? duplicateFields.join(', ') : 'record';
    return response.status(409).json({ status: 'error', message: `Duplicate value for ${fieldLabel}.` });
  }

  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return response.status(400).json({ status: 'error', message: 'Malformed JSON request body.' });
  }

  const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  if (statusCode >= 500) console.error(error);
  response.status(statusCode).json({
    status: 'error',
    message: statusCode >= 500 ? 'An unexpected server error occurred.' : error.message,
    ...(error.details && statusCode < 500 ? { details: error.details } : {}),
  });
}
