const express = require('express');
const { parseId, readUserName } = require('../middleware/validators');

function createBatchesRouter(batchService) {
  const router = express.Router();

  // GET /batches - all batches with transaction counts
  router.get('/', (req, res) => {
    res.json({ batches: batchService.listBatches() });
  });

  // GET /batches/:id - one batch, its transactions and rejected rows
  router.get('/:id', (req, res) => {
    res.json(batchService.getBatchDetails(parseId(req.params.id, 'Batch id')));
  });

  // POST /batches/:id/approve  (JSON: { "approved_by": "<checker name>" })
  router.post('/:id/approve', (req, res) => {
    const id = parseId(req.params.id, 'Batch id');
    const approvedBy = readUserName(req.body?.approved_by, 'checker', 'approved_by');
    res.json(batchService.approveBatch(id, approvedBy));
  });

  return router;
}

module.exports = { createBatchesRouter };
