const express = require('express');
const { AppError } = require('../errors');
const { parseId } = require('../middleware/validators');

const MAX_LIMIT = 500;

function createAuditLogsRouter(auditService) {
  const router = express.Router();

  // GET /audit-logs?batch_id=1&limit=50
  router.get('/', (req, res) => {
    const batchId = req.query.batch_id ? parseId(req.query.batch_id, 'batch_id') : undefined;
    let limit = 100;
    if (req.query.limit !== undefined) {
      limit = Number(req.query.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
        throw new AppError(400, `limit must be an integer between 1 and ${MAX_LIMIT}`);
      }
    }
    res.json({ audit_logs: auditService.list({ batchId, limit }) });
  });

  return router;
}

module.exports = { createAuditLogsRouter };
