import { z } from 'zod';

export const idParamSchema = z.string().trim().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'Invalid identifier format.');

function formatIssues(issues) {
  return issues.reduce((details, issue) => {
    const field = issue.path.join('.') || 'body';
    details[field] = [...(details[field] ?? []), issue.message];
    return details;
  }, {});
}

export function validateBody(schema) {
  return (request, _response, next) => {
    const result = schema.safeParse(request.body);
    if (!result.success) {
      const error = new Error('Request body validation failed.');
      error.statusCode = 400;
      error.details = formatIssues(result.error.issues);
      return next(error);
    }
    request.validatedBody = result.data;
    next();
  };
}

export function validateIdParam(paramName = 'id') {
  return (request, response, next) => {
    const result = idParamSchema.safeParse(request.params[paramName]);
    if (!result.success) {
      return response.status(400).json({ status: 'error', message: 'Invalid record identifier.' });
    }
    request.params[paramName] = result.data;
    next();
  };
}
