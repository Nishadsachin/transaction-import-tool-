const { parse } = require('csv-parse/sync');
const { AppError } = require('../errors');

const REQUIRED_COLUMNS = ['transaction_id', 'customer_name', 'account_number', 'amount'];
const NUMBER_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
const MAX_DECIMALS = 2;

/**
 * Parses CSV text into rows keyed by column name.
 * Throws AppError(400) when the file itself is unusable (empty, bad header, malformed CSV).
 *
 * @returns {{ line: number, columnCount: number, expectedColumns: number, data: Record<string, string> }[]}
 */
function parseCsv(content) {
  let records;
  try {
    records = parse(content, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      relax_column_count: true,
      info: true,
    });
  } catch (err) {
    throw new AppError(400, `Could not parse CSV file: ${err.message}`);
  }

  if (records.length === 0) {
    throw new AppError(400, 'The CSV file is empty.');
  }

  const [headerRecord, ...dataRecords] = records;
  const header = headerRecord.record.map((name) => name.toLowerCase());

  const missing = REQUIRED_COLUMNS.filter((col) => !header.includes(col));
  if (missing.length > 0) {
    throw new AppError(400, `CSV header is missing required column(s): ${missing.join(', ')}`, {
      expected_header: REQUIRED_COLUMNS.join(','),
      received_header: headerRecord.record.join(','),
    });
  }

  if (dataRecords.length === 0) {
    throw new AppError(400, 'The CSV file has a header but no data rows.');
  }

  return dataRecords.map(({ record, info }) => ({
    line: info.lines,
    columnCount: record.length,
    expectedColumns: header.length,
    data: Object.fromEntries(header.map((col, i) => [col, record[i] ?? ''])),
  }));
}

/** Returns an error message for an invalid amount, or null if it is valid. */
function validateAmount(raw) {
  if (!NUMBER_PATTERN.test(raw)) return 'amount must be a valid number';
  const value = Number(raw);
  if (!Number.isFinite(value)) return 'amount is too large';
  if (value <= 0) return 'amount must be greater than zero';
  const decimals = (raw.split('.')[1] || '').length;
  if (decimals > MAX_DECIMALS) return `amount can have at most ${MAX_DECIMALS} decimal places`;
  return null;
}

/**
 * Validates parsed rows.
 *  - all fields are mandatory
 *  - amount must be a number > 0 (max 2 decimals)
 *  - transaction_id must be unique within the file AND across the system
 *
 * @param rows output of parseCsv
 * @param options.transactionIdExists  (id) => boolean, checks the database
 */
function validateRows(rows, { transactionIdExists = () => false } = {}) {
  const valid = [];
  const invalid = [];
  const firstSeenOnLine = new Map();

  for (const { line, columnCount, expectedColumns, data } of rows) {
    const errors = [];

    if (columnCount !== expectedColumns) {
      errors.push(`expected ${expectedColumns} columns but found ${columnCount}`);
    }

    for (const col of REQUIRED_COLUMNS) {
      if (!data[col]) errors.push(`${col} is required`);
    }

    if (data.amount) {
      const amountError = validateAmount(data.amount);
      if (amountError) errors.push(amountError);
    }

    const id = data.transaction_id;
    if (id) {
      if (firstSeenOnLine.has(id)) {
        errors.push(`duplicate transaction_id in this file (first seen on line ${firstSeenOnLine.get(id)})`);
      } else {
        firstSeenOnLine.set(id, line);
        if (transactionIdExists(id)) errors.push('transaction_id already exists in the system');
      }
    }

    if (errors.length > 0) {
      invalid.push({ line, transaction_id: id || null, errors });
    } else {
      valid.push({
        line,
        transaction_id: id,
        customer_name: data.customer_name,
        account_number: data.account_number,
        amount: Number(data.amount),
      });
    }
  }

  return { valid, invalid };
}

module.exports = { parseCsv, validateRows, validateAmount, REQUIRED_COLUMNS };
