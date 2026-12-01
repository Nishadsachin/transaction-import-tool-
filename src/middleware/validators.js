const { AppError } = require('../errors');

const MAX_USER_NAME_LENGTH = 50;

/** Reads a user name from the request body, falling back to a default. */
function readUserName(value, fallback, fieldName) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  if (typeof value !== 'string') throw new AppError(400, `${fieldName} must be a string`);
  const name = value.trim();
  if (name.length > MAX_USER_NAME_LENGTH) {
    throw new AppError(400, `${fieldName} must be at most ${MAX_USER_NAME_LENGTH} characters`);
  }
  return name;
}

/** Parses a positive integer route parameter such as /batches/:id. */
function parseId(raw, label = 'id') {
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
    throw new AppError(400, `${label} must be a positive integer`);
  }
  return Number(raw);
}

module.exports = { readUserName, parseId };
