const multer = require('multer');
const { AppError } = require('../errors');
const { MAX_FILE_SIZE_MB } = require('../routes/upload');

function notFound(req, res) {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
}

// Express recognises error handlers by their 4 arguments, so `next` must stay.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.message, ...(err.details && { details: err.details }) });
  }

  if (err instanceof multer.MulterError) {
    const messages = {
      LIMIT_FILE_SIZE: `File is too large (max ${MAX_FILE_SIZE_MB} MB)`,
      LIMIT_UNEXPECTED_FILE: 'Unexpected file field. Send the CSV in a form-data field named "file".',
    };
    return res.status(400).json({ error: messages[err.code] || err.message });
  }

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }

  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
}

module.exports = { notFound, errorHandler };
