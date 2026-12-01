const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { parseCsv, validateRows, validateAmount } = require('../src/services/csvValidator');
const { AppError } = require('../src/errors');

const HEADER = 'transaction_id,customer_name,account_number,amount';

describe('parseCsv', () => {
  test('parses rows and reports file line numbers', () => {
    const rows = parseCsv(`${HEADER}\nT1,Alice,111,10\n\nT2,Bob,222,20\n`);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0].data, { transaction_id: 'T1', customer_name: 'Alice', account_number: '111', amount: '10' });
    assert.equal(rows[0].line, 2);
    assert.equal(rows[1].line, 4);
  });

  test('accepts header in any case and column order, with a BOM', () => {
    const rows = parseCsv('﻿Amount,Transaction_ID,Customer_Name,Account_Number\n5,T1,Alice,111');
    assert.equal(rows[0].data.amount, '5');
    assert.equal(rows[0].data.transaction_id, 'T1');
  });

  test('rejects an empty file', () => {
    assert.throws(() => parseCsv(''), (err) => err instanceof AppError && /empty/.test(err.message));
  });

  test('rejects a header with missing columns', () => {
    assert.throws(() => parseCsv('transaction_id,amount\nT1,10'), /missing required column\(s\): customer_name, account_number/);
  });

  test('rejects a file with only a header', () => {
    assert.throws(() => parseCsv(HEADER), /no data rows/);
  });
});

describe('validateAmount', () => {
  test('accepts positive numbers with up to 2 decimals', () => {
    for (const ok of ['1', '0.01', '1500.50', '9999.99', '.5']) assert.equal(validateAmount(ok), null, ok);
  });

  test('rejects zero, negatives, text and too many decimals', () => {
    assert.match(validateAmount('0'), /greater than zero/);
    assert.match(validateAmount('-5'), /greater than zero/);
    assert.match(validateAmount('abc'), /valid number/);
    assert.match(validateAmount('1,000'), /valid number/);
    assert.match(validateAmount('10.505'), /2 decimal places/);
  });
});

describe('validateRows', () => {
  const rowsFrom = (body) => parseCsv(`${HEADER}\n${body}`);

  test('splits valid and invalid rows with reasons', () => {
    const { valid, invalid } = validateRows(rowsFrom('T1,Alice,111,10\nT2,,222,0'));
    assert.equal(valid.length, 1);
    assert.equal(valid[0].amount, 10);
    assert.deepEqual(invalid, [
      { line: 3, transaction_id: 'T2', errors: ['customer_name is required', 'amount must be greater than zero'] },
    ]);
  });

  test('detects duplicate transaction_id inside the file', () => {
    const { valid, invalid } = validateRows(rowsFrom('T1,Alice,111,10\nT1,Bob,222,20'));
    assert.equal(valid.length, 1);
    assert.match(invalid[0].errors[0], /duplicate transaction_id in this file \(first seen on line 2\)/);
  });

  test('detects transaction_id that already exists in the system', () => {
    const { invalid } = validateRows(rowsFrom('T1,Alice,111,10'), { transactionIdExists: (id) => id === 'T1' });
    assert.deepEqual(invalid[0].errors, ['transaction_id already exists in the system']);
  });

  test('flags rows with the wrong number of columns', () => {
    const { invalid } = validateRows(rowsFrom('T1,Smith, John,111,10'));
    assert.match(invalid[0].errors[0], /expected 4 columns but found 5/);
  });
});
