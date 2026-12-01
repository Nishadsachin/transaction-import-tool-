const AuditAction = Object.freeze({
  BATCH_UPLOADED: 'BATCH_UPLOADED',
  BATCH_APPROVED: 'BATCH_APPROVED',
});

function toAuditDto(row) {
  return { ...row, details: row.details ? JSON.parse(row.details) : null };
}

function createAuditService(db) {
  const insertStmt = db.prepare(
    `INSERT INTO audit_logs (action, entity_type, entity_id, performed_by, details)
     VALUES (?, ?, ?, ?, ?)`
  );
  const listAllStmt = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?');
  const listByBatchStmt = db.prepare(
    `SELECT * FROM audit_logs WHERE entity_type = 'BATCH' AND entity_id = ? ORDER BY id DESC LIMIT ?`
  );

  return {
    log({ action, entityType, entityId = null, performedBy, details = null }) {
      insertStmt.run(action, entityType, entityId, performedBy, details ? JSON.stringify(details) : null);
    },

    list({ batchId, limit = 100 } = {}) {
      const rows = batchId ? listByBatchStmt.all(batchId, limit) : listAllStmt.all(limit);
      return rows.map(toAuditDto);
    },
  };
}

module.exports = { createAuditService, AuditAction };
