const { AppError } = require('../errors');
const { withTransaction, NOW_SQL } = require('../db');
const { parseCsv, validateRows } = require('./csvValidator');
const { AuditAction } = require('./auditService');

const BatchStatus = Object.freeze({
  PENDING: 'PENDING', // has valid transactions waiting for a checker
  AUTHORIZED: 'AUTHORIZED', // approved by a checker
  FAILED: 'FAILED', // no valid rows, nothing to approve
});

const BATCH_SUMMARY_SQL = `
  SELECT b.id, b.file_name, b.status, b.total_rows, b.valid_rows, b.invalid_rows,
         b.uploaded_by, b.uploaded_at, b.approved_by, b.approved_at,
         COUNT(t.id)                                        AS transaction_count,
         COUNT(CASE WHEN t.status = 'PENDING'    THEN 1 END) AS pending_count,
         COUNT(CASE WHEN t.status = 'AUTHORIZED' THEN 1 END) AS authorized_count,
         COALESCE(ROUND(SUM(t.amount), 2), 0)              AS total_amount
  FROM batches b
  LEFT JOIN transactions t ON t.batch_id = b.id
`;

function createBatchService(db, audit) {
  const stmts = {
    insertBatch: db.prepare(
      `INSERT INTO batches (file_name, status, total_rows, valid_rows, invalid_rows, errors_json, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ),
    insertTransaction: db.prepare(
      `INSERT INTO transactions (batch_id, transaction_id, customer_name, account_number, amount)
       VALUES (?, ?, ?, ?, ?)`
    ),
    transactionExists: db.prepare('SELECT 1 FROM transactions WHERE transaction_id = ?'),
    listSummaries: db.prepare(`${BATCH_SUMMARY_SQL} GROUP BY b.id ORDER BY b.id DESC`),
    getSummary: db.prepare(`${BATCH_SUMMARY_SQL} WHERE b.id = ? GROUP BY b.id`),
    getBatchRow: db.prepare('SELECT * FROM batches WHERE id = ?'),
    listTransactions: db.prepare(
      `SELECT id, transaction_id, customer_name, account_number, amount, status, created_at, authorized_at
       FROM transactions WHERE batch_id = ? ORDER BY id`
    ),
    authorizeTransactions: db.prepare(
      `UPDATE transactions SET status = 'AUTHORIZED', authorized_at = ${NOW_SQL}
       WHERE batch_id = ? AND status = 'PENDING'`
    ),
    markBatchApproved: db.prepare(
      `UPDATE batches SET status = 'AUTHORIZED', approved_by = ?, approved_at = ${NOW_SQL} WHERE id = ?`
    ),
  };

  function getSummaryOrThrow(id) {
    const batch = stmts.getSummary.get(id);
    if (!batch) throw new AppError(404, `Batch ${id} not found`);
    return batch;
  }

  return {
    /** Parses + validates a CSV, stores valid rows as PENDING, and logs the upload. */
    createBatchFromCsv({ fileName, content, uploadedBy }) {
      const rows = parseCsv(content);

      return withTransaction(db, () => {
        const { valid, invalid } = validateRows(rows, {
          transactionIdExists: (id) => Boolean(stmts.transactionExists.get(id)),
        });

        const status = valid.length > 0 ? BatchStatus.PENDING : BatchStatus.FAILED;
        const { lastInsertRowid } = stmts.insertBatch.run(
          fileName,
          status,
          rows.length,
          valid.length,
          invalid.length,
          JSON.stringify(invalid),
          uploadedBy
        );
        const batchId = Number(lastInsertRowid);

        for (const txn of valid) {
          stmts.insertTransaction.run(batchId, txn.transaction_id, txn.customer_name, txn.account_number, txn.amount);
        }

        audit.log({
          action: AuditAction.BATCH_UPLOADED,
          entityType: 'BATCH',
          entityId: batchId,
          performedBy: uploadedBy,
          details: { file_name: fileName, status, total_rows: rows.length, valid_rows: valid.length, invalid_rows: invalid.length },
        });

        return { batch: getSummaryOrThrow(batchId), errors: invalid };
      });
    },

    listBatches() {
      return stmts.listSummaries.all();
    },

    getBatchDetails(id) {
      const batch = getSummaryOrThrow(id);
      const { errors_json } = stmts.getBatchRow.get(id);
      return {
        batch,
        transactions: stmts.listTransactions.all(id),
        errors: JSON.parse(errors_json),
      };
    },

    /** Checker approval: moves all PENDING transactions of the batch to AUTHORIZED. */
    approveBatch(id, approvedBy) {
      return withTransaction(db, () => {
        const batch = stmts.getBatchRow.get(id);
        if (!batch) throw new AppError(404, `Batch ${id} not found`);
        if (batch.status === BatchStatus.AUTHORIZED) {
          throw new AppError(409, `Batch ${id} is already approved (by ${batch.approved_by} at ${batch.approved_at})`);
        }
        if (batch.status === BatchStatus.FAILED) {
          throw new AppError(409, `Batch ${id} has no valid transactions to approve`);
        }
        if (batch.uploaded_by.toLowerCase() === approvedBy.toLowerCase()) {
          throw new AppError(403, 'Maker-checker rule: the user who uploaded a batch cannot approve it');
        }

        const { changes } = stmts.authorizeTransactions.run(id);
        stmts.markBatchApproved.run(approvedBy, id);

        audit.log({
          action: AuditAction.BATCH_APPROVED,
          entityType: 'BATCH',
          entityId: id,
          performedBy: approvedBy,
          details: { authorized_count: Number(changes) },
        });

        return { batch: getSummaryOrThrow(id), authorized_count: Number(changes) };
      });
    },
  };
}

module.exports = { createBatchService, BatchStatus };
