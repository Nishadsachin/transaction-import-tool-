const path = require('node:path');
const express = require('express');
const swaggerUi = require('swagger-ui-express');

const openApiSpec = require('../docs/openapi.json');
const { createAuditService } = require('./services/auditService');
const { createBatchService } = require('./services/batchService');
const { createUploadRouter } = require('./routes/upload');
const { createBatchesRouter } = require('./routes/batches');
const { createAuditLogsRouter } = require('./routes/auditLogs');
const { notFound, errorHandler } = require('./middleware/errorHandler');

/** Builds the Express app. The database is injected so tests can use an in-memory one. */
function createApp({ db }) {
  const auditService = createAuditService(db);
  const batchService = createBatchService(db, auditService);

  const app = express();
  app.use(express.json({ limit: '100kb' }));

  // Dashboard (static HTML) and Swagger docs
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  // API
  app.use(createUploadRouter(batchService));
  app.use('/batches', createBatchesRouter(batchService));
  app.use('/audit-logs', createAuditLogsRouter(auditService));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
