/**
 * An error that is safe to show to the API client.
 * `status` is the HTTP status code; `details` is optional extra context.
 */
class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.details = details;
  }
}

module.exports = { AppError };
