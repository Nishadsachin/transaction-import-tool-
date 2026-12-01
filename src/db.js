const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'app.db');

// ISO-8601 UTC timestamp, e.g. 2026-12-01T10:15:30.123Z
const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS batches (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name     TEXT    NOT NULL,
  status        TEXT    NOT NULL CHECK (status IN ('PENDING', 'AUTHORIZED', 'FAILED')),
  total_rows    INTEGER NOT NULL DEFAULT 0,
  valid_rows    INTEGER NOT NULL DEFAULT 0,
  invalid_rows  INTEGER NOT NULL DEFAULT 0,
  errors_json   TEXT    NOT NULL DEFAULT '[]',
  uploaded_by   TEXT    NOT NULL,
  uploaded_at   TEXT    NOT NULL DEFAULT (${NOW_SQL}),
  approved_by   TEXT,
  approved_at   TEXT
);

CREATE TABLE IF NOT EXISTS transactions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id        INTEGER NOT NULL REFERENCES batches(id),
  transaction_id  TEXT    NOT NULL UNIQUE,
  customer_name   TEXT    NOT NULL,
  account_number  TEXT    NOT NULL,
  amount          REAL    NOT NULL CHECK (amount > 0),
  status          TEXT    NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'AUTHORIZED')),
  created_at      TEXT    NOT NULL DEFAULT (${NOW_SQL}),
  authorized_at   TEXT
);

CREATE INDEX IF NOT EXISTS idx_transactions_batch_id ON transactions (batch_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  action        TEXT    NOT NULL,
  entity_type   TEXT    NOT NULL,
  entity_id     INTEGER,
  performed_by  TEXT    NOT NULL,
  details       TEXT,
  created_at    TEXT    NOT NULL DEFAULT (${NOW_SQL})
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
`;

/**
 * Opens (and creates if needed) the SQLite database and applies the schema.
 * Pass ':memory:' for a throwaway database (used by the tests).
 */
function openDatabase(file = process.env.DB_PATH || DEFAULT_DB_PATH) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  return db;
}

/** Runs `fn` inside a database transaction; rolls back if it throws. */
function withTransaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { openDatabase, withTransaction, NOW_SQL };
