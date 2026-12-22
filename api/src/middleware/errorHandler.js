/**
 * Returns a consistent JSON response for malformed JSON and unexpected errors.
 *
 * @param {Error & { status?: number; type?: string }} error
 * @param {import('express').Request} _request
 * @param {import('express').Response} response
 * @param {import('express').NextFunction} _next
 * @returns {void}
 */
export function errorHandler(error, _request, response, _next) {
  if (error instanceof SyntaxError && error.status === 400 && error.type === 'entity.parse.failed') {
    response.status(400).json({ error: 'Malformed JSON body' });
    return;
  }

  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error(error);
  response.status(status).json({ error: status === 500 ? 'Internal server error' : error.message });
}
