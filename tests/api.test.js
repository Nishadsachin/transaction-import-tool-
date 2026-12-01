const fs = require('node:fs');
const path = require('node:path');
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { openDatabase } = require('../src/db');
const { createApp } = require('../src/app');

const SAMPLE_CSV = fs.readFileSync(path.join(__dirname, '..', 'sample', 'transactions.csv'));
const HEADER = 'transaction_id,customer_name,account_number,amount';

let app;
beforeEach(() => {
  app = createApp({ db: openDatabase(':memory:') });
});

function upload(content, { fileName = 'test.csv', user = 'maker1' } = {}) {
  return request(app)
    .post('/upload')
    .field('uploaded_by', user)
    .attach('file', Buffer.from(content), { filename: fileName, contentType: 'text/csv' });
}

describe('POST /upload', () => {
  test('stores valid rows as PENDING and returns reasons for invalid rows', async () => {
    const res = await upload(SAMPLE_CSV, { fileName: 'transactions.csv' });
    assert.equal(res.status, 201);
    assert.equal(res.body.batch.status, 'PENDING');
    assert.equal(res.body.batch.total_rows, 13);
    assert.equal(res.body.batch.valid_rows, 6);
    assert.equal(res.body.batch.invalid_rows, 7);
    assert.equal(res.body.batch.pending_count, 6);

    const reasons = res.body.errors.flatMap((e) => e.errors);
    assert.ok(reasons.includes('amount must be greater than zero'));
    assert.ok(reasons.includes('customer_name is required'));
    assert.ok(reasons.includes('account_number is required'));
    assert.ok(reasons.includes('transaction_id is required'));
    assert.ok(reasons.includes('amount must be a valid number'));
    assert.ok(reasons.some((r) => r.startsWith('duplicate transaction_id in this file')));
  });

  test('rejects transaction_ids that already exist from an earlier batch', async () => {
    await upload(`${HEADER}\nT1,Alice,111,10`);
    const res = await upload(`${HEADER}\nT1,Alice,111,10\nT2,Bob,222,20`);
    assert.equal(res.status, 201);
    assert.equal(res.body.batch.valid_rows, 1);
    assert.deepEqual(res.body.errors[0].errors, ['transaction_id already exists in the system']);
  });

  test('marks the batch FAILED when no row is valid', async () => {
    const res = await upload(`${HEADER}\nT1,,111,0`);
    assert.equal(res.status, 201);
    assert.equal(res.body.batch.status, 'FAILED');
  });

  test('returns 400 when no file is sent', async () => {
    const res = await request(app).post('/upload');
    assert.equal(res.status, 400);
    assert.match(res.body.error, /No file uploaded/);
  });

  test('returns 400 for a non-CSV file', async () => {
    const res = await upload('hello', { fileName: 'notes.txt' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'Only .csv files are allowed');
  });

  test('returns 400 when header columns are missing', async () => {
    const res = await upload('id,name\n1,Alice');
    assert.equal(res.status, 400);
    assert.match(res.body.error, /missing required column/);
  });
});

describe('GET /batches', () => {
  test('lists batches with transaction counts', async () => {
    await upload(SAMPLE_CSV);
    const res = await request(app).get('/batches');
    assert.equal(res.status, 200);
    assert.equal(res.body.batches.length, 1);
    const [batch] = res.body.batches;
    assert.equal(batch.transaction_count, 6);
    assert.equal(batch.pending_count, 6);
    assert.equal(batch.authorized_count, 0);
  });

  test('GET /batches/:id returns transactions and rejected rows', async () => {
    const { body } = await upload(SAMPLE_CSV);
    const res = await request(app).get(`/batches/${body.batch.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.transactions.length, 6);
    assert.equal(res.body.errors.length, 7);
  });

  test('GET /batches/:id returns 404 / 400 for unknown or invalid ids', async () => {
    assert.equal((await request(app).get('/batches/999')).status, 404);
    assert.equal((await request(app).get('/batches/abc')).status, 400);
  });
});

describe('POST /batches/:id/approve', () => {
  test('full maker-checker flow with audit log', async () => {
    const { body } = await upload(SAMPLE_CSV, { user: 'maker1' });
    const id = body.batch.id;

    // Maker cannot approve their own batch
    const selfApprove = await request(app).post(`/batches/${id}/approve`).send({ approved_by: 'MAKER1' });
    assert.equal(selfApprove.status, 403);

    // Checker approves
    const approve = await request(app).post(`/batches/${id}/approve`).send({ approved_by: 'checker1' });
    assert.equal(approve.status, 200);
    assert.equal(approve.body.authorized_count, 6);
    assert.equal(approve.body.batch.status, 'AUTHORIZED');
    assert.equal(approve.body.batch.approved_by, 'checker1');

    const details = await request(app).get(`/batches/${id}`);
    assert.ok(details.body.transactions.every((t) => t.status === 'AUTHORIZED' && t.authorized_at));

    // Cannot approve twice
    const again = await request(app).post(`/batches/${id}/approve`).send({ approved_by: 'checker1' });
    assert.equal(again.status, 409);

    const logs = await request(app).get('/audit-logs');
    assert.deepEqual(logs.body.audit_logs.map((l) => l.action), ['BATCH_APPROVED', 'BATCH_UPLOADED']);
    assert.equal(logs.body.audit_logs[0].performed_by, 'checker1');
    assert.equal(logs.body.audit_logs[1].details.valid_rows, 6);
  });

  test('returns 409 for a FAILED batch and 404 for an unknown batch', async () => {
    const { body } = await upload(`${HEADER}\nT1,,111,0`);
    assert.equal((await request(app).post(`/batches/${body.batch.id}/approve`).send({ approved_by: 'c' })).status, 409);
    assert.equal((await request(app).post('/batches/999/approve').send({ approved_by: 'c' })).status, 404);
  });

  test('returns 400 for malformed JSON', async () => {
    const res = await request(app).post('/batches/1/approve').set('Content-Type', 'application/json').send('{bad');
    assert.equal(res.status, 400);
  });
});

describe('GET /audit-logs', () => {
  test('filters by batch_id and validates limit', async () => {
    await upload(`${HEADER}\nT1,Alice,111,10`);
    await upload(`${HEADER}\nT2,Bob,222,20`);
    const res = await request(app).get('/audit-logs?batch_id=2');
    assert.equal(res.body.audit_logs.length, 1);
    assert.equal(res.body.audit_logs[0].entity_id, 2);
    assert.equal((await request(app).get('/audit-logs?limit=0')).status, 400);
  });
});
