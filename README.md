# Transaction Import Tool

A small maker-checker web app for an operations team:

1. A **Maker** uploads a CSV of transactions.
2. Each row is validated. Valid rows are stored as **PENDING**, and invalid rows come back with a reason.
3. A **Checker** (a different user) approves the batch, which moves all of its pending transactions to **AUTHORIZED**.
4. Every upload and approval is written to an **audit log**.

**Stack:** Node.js + Express 5, SQLite (Node's built-in `node:sqlite`, so nothing native to compile), Multer for uploads, csv-parse, Swagger UI, and `node:test` + Supertest for tests.

---

## Setup

Requirements: **Node.js 22.13 or later** (built and tested on Node 24).

```bash
git clone <repo-url>
cd <repo-folder>
npm install
npm start
```

| URL | What |
|-----|------|
| http://localhost:3000 | Dashboard (upload, batches, approve, audit log) |
| http://localhost:3000/api-docs | Swagger UI for every API endpoint |
| http://localhost:3000/health | Health check |

The database file is created automatically at `data/app.db`. To start fresh, stop the server and delete that folder.

Environment variables (optional):

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `3000` | HTTP port |
| `DB_PATH` | `data/app.db` | SQLite file location |

Run the tests with:

```bash
npm test
```

---

## CSV format

```csv
transaction_id,customer_name,account_number,amount
TXN1001,Aarav Sharma,1234567890,1500.50
```

`sample/transactions.csv` is the sample file. It has 13 rows: 6 valid and 7 invalid, with one row for each validation rule.
`sample/transactions_batch2.csv` is a second file that reuses `TXN1001`, to show the check against transaction IDs already in the database.

### Validation rules

| Level | Rule | Result |
|-------|------|--------|
| File | Must be `.csv`, at most 2 MB | `400` |
| File | Must not be empty and must have at least one data row | `400` |
| File | Header must contain all 4 columns (any case, any order, BOM allowed) | `400` with the missing columns |
| Row | Every field is mandatory | `customer_name is required` |
| Row | `amount` must be numeric, greater than 0, with at most 2 decimals | `amount must be greater than zero` and similar |
| Row | `transaction_id` must be unique **within the file** (bonus) | `duplicate transaction_id in this file (first seen on line 3)` |
| Row | `transaction_id` must be unique **across the system** | `transaction_id already exists in the system` |
| Row | Column count must match the header | `expected 4 columns but found 5` |

Each row error reports the file **line number** (the header is line 1), so the operations team can fix the file.

---

## API

| Method | Path | Body | Description |
|--------|------|------|-------------|
| POST | `/upload` | form-data: `file`, `uploaded_by` | Upload a CSV. Returns `201` with the batch summary and the rejected rows. |
| GET | `/batches` | – | All batches with `transaction_count`, `pending_count`, `authorized_count` and `total_amount` |
| GET | `/batches/{id}` | – | One batch with its transactions and rejected rows |
| POST | `/batches/{id}/approve` | JSON: `{ "approved_by": "checker1" }` | Moves PENDING transactions to AUTHORIZED |
| GET | `/audit-logs` | query: `batch_id`, `limit` | Audit trail, newest first |

### Batch status

| Status | Meaning |
|--------|---------|
| `PENDING` | Has valid transactions waiting for approval |
| `AUTHORIZED` | Approved by a checker |
| `FAILED` | No valid rows, so there is nothing to approve |

### Error responses

All errors use the shape `{ "error": "message" }`.

| Code | When |
|------|------|
| 400 | Bad file, bad header, invalid id, invalid JSON |
| 403 | The maker tries to approve their own batch (maker-checker rule) |
| 404 | The batch does not exist |
| 409 | The batch is already approved, or is FAILED |

---

## How to test it (step by step)

### Option A: Dashboard (easiest)

1. Run `npm start` and open http://localhost:3000.
2. **Upload.** Keep the maker name `maker1`, choose `sample/transactions.csv`, then click **Upload**.
   - You should see *Batch #1, 13 rows: 6 valid, 7 invalid*, followed by a table of the 7 rejected rows and their reasons.
3. **Batches table.** Batch #1 is `PENDING` with Pending = 6 and Authorized = 0.
4. **View.** Click **View** to see the 6 transactions, all `PENDING`, and the rejected rows.
5. **Maker-checker rule.** Change *Checker name* to `maker1` and click **Approve**. You get the error *"the user who uploaded a batch cannot approve it"*.
6. **Approve.** Change *Checker name* back to `checker1` and click **Approve**. Batch #1 becomes `AUTHORIZED`, with Pending = 0 and Authorized = 6.
7. **Duplicates across batches.** Upload `sample/transactions_batch2.csv`. You get 3 valid rows and 1 invalid row, because `TXN1001` already exists.
8. **Audit log.** The bottom table shows `BATCH_UPLOADED` ×2 and `BATCH_APPROVED` ×1, with who did each one and when.
9. **Edge cases.** Upload a `.txt` file, a CSV with a wrong header, or an empty CSV. Each one shows a clear error.

### Option B: Swagger UI

Open http://localhost:3000/api-docs. Every endpoint has a **Try it out** button, including a file picker for `/upload`.

### Option C: curl / Postman

```bash
# 1. Upload (maker)
curl -F "file=@sample/transactions.csv" -F "uploaded_by=maker1" http://localhost:3000/upload

# 2. List batches
curl http://localhost:3000/batches

# 3. Batch details
curl http://localhost:3000/batches/1

# 4. Maker tries to approve their own batch -> 403
curl -X POST http://localhost:3000/batches/1/approve -H "Content-Type: application/json" -d "{\"approved_by\":\"maker1\"}"

# 5. Checker approves -> 200
curl -X POST http://localhost:3000/batches/1/approve -H "Content-Type: application/json" -d "{\"approved_by\":\"checker1\"}"

# 6. Approving again -> 409
curl -X POST http://localhost:3000/batches/1/approve -H "Content-Type: application/json" -d "{\"approved_by\":\"checker1\"}"

# 7. Audit log
curl http://localhost:3000/audit-logs
curl "http://localhost:3000/audit-logs?batch_id=1"
```

In Postman, for `/upload`: choose **Body → form-data**, add the key `file` (type **File**) and the key `uploaded_by` (type Text).

### Option D: Automated tests

`npm test` runs 24 tests:
- unit tests for the CSV parser and validator
- API tests against an in-memory database, covering upload, the error cases, listing, the maker-checker flow and the audit log

---

## Project structure

```
src/
  server.js              # starts the HTTP server
  app.js                 # builds the Express app (DB injected, so tests use :memory:)
  db.js                  # SQLite connection, schema, transaction helper
  errors.js              # AppError (status + client-safe message)
  routes/                # HTTP layer only: parse input, call service, send response
    upload.js  batches.js  auditLogs.js
  services/              # business logic, no Express code
    csvValidator.js      # pure parsing + validation (unit-tested)
    batchService.js      # upload, list, details, approve
    auditService.js      # write / read audit log
  middleware/
    validators.js        # id + user name input checks
    errorHandler.js      # one place that turns errors into JSON responses
public/                  # dashboard (plain HTML/CSS/JS)
docs/openapi.json        # Swagger spec
sample/                  # sample CSV files
tests/                   # node:test + supertest
```

## Database design

```
batches                       transactions                     audit_logs
-------                       ------------                     ----------
id PK                         id PK                            id PK
file_name                     batch_id FK -> batches.id        action  (BATCH_UPLOADED | BATCH_APPROVED)
status (PENDING|AUTHORIZED|   transaction_id UNIQUE            entity_type ('BATCH')
        FAILED)               customer_name                    entity_id
total_rows / valid_rows /     account_number                   performed_by
  invalid_rows                amount  CHECK (amount > 0)       details (JSON)
errors_json (rejected rows)   status (PENDING|AUTHORIZED)      created_at
uploaded_by / uploaded_at     created_at / authorized_at
approved_by / approved_at
```

- `transaction_id` has a `UNIQUE` constraint, so the database enforces uniqueness even if the application check were skipped.
- `CHECK` constraints protect the `status` and `amount` values.
- An upload (batch, transactions, audit entry) and an approval each run inside **one database transaction**, so a failure never leaves partial data behind.
- Rejected rows are stored as JSON on the batch, so `GET /batches/{id}` can show them again later.

## Assumptions and design decisions

- **Users:** there is no authentication, as allowed by the scope. The maker and checker names are passed as `uploaded_by` and `approved_by`. To show the maker-checker principle, the same person cannot approve their own batch.
- A file where **no** row is valid is still recorded as a `FAILED` batch, for traceability. It cannot be approved.
- Amounts are limited to 2 decimal places, as for currency.
- `node:sqlite` was chosen so the project runs with `npm install` alone, with no native build tools on Windows.
