/**
 * An error carrying an HTTP status code. Throw (or pass to a callback) and the
 * central error handler turns it into a JSON response with that status.
 */
export class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
  }
}

export const badRequest = (message = 'Bad request') => new HttpError(400, message);
