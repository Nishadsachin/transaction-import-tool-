// Simple dashboard for the Transaction Import Tool. Talks only to the REST API.

const $ = (selector) => document.querySelector(selector);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const formatAmount = (n) => Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatTime = (iso) => (iso ? new Date(iso).toLocaleString() : '-');
const badge = (status) => `<span class="badge ${escapeHtml(status)}">${escapeHtml(status)}</span>`;
const message = (type, html) => `<div class="msg ${type}">${html}</div>`;

async function api(path, options) {
  const res = await fetch(path, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

function renderRowErrors(errors) {
  if (!errors.length) return '';
  const rows = errors.map((e) => `
    <tr>
      <td>${e.line}</td>
      <td>${escapeHtml(e.transaction_id ?? '-')}</td>
      <td class="wrap"><ul class="errors">${e.errors.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}</ul></td>
    </tr>`).join('');
  return `
    <h3>Rejected rows (${errors.length})</h3>
    <div class="table-wrap"><table>
      <thead><tr><th>Line</th><th>transaction_id</th><th>Reason</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
}

// ---------- Upload ----------
$('#upload-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const resultBox = $('#upload-result');
  const file = $('#csv-file').files[0];
  if (!file) return;

  const form = new FormData();
  form.append('uploaded_by', $('#maker-name').value);
  form.append('file', file);

  try {
    const { batch, errors } = await api('/upload', { method: 'POST', body: form });
    const type = batch.status === 'FAILED' ? 'err' : errors.length ? 'warn' : 'ok';
    resultBox.innerHTML = message(type,
      `Batch <b>#${batch.id}</b> created with status ${badge(batch.status)} &mdash;
       ${batch.total_rows} rows: <b>${batch.valid_rows} valid</b>, <b>${batch.invalid_rows} invalid</b>.`)
      + renderRowErrors(errors);
    $('#upload-form').reset();
    $('#maker-name').value = batch.uploaded_by;
    await Promise.all([loadBatches(), loadAuditLogs()]);
  } catch (err) {
    resultBox.innerHTML = message('err', escapeHtml(err.message));
  }
});

// ---------- Batches ----------
async function loadBatches() {
  const body = $('#batches-body');
  try {
    const { batches } = await api('/batches');
    if (!batches.length) {
      body.innerHTML = '<tr><td colspan="10" class="empty">No batches yet. Upload a CSV to get started.</td></tr>';
      return;
    }
    body.innerHTML = batches.map((b) => `
      <tr>
        <td>#${b.id}</td>
        <td>${escapeHtml(b.file_name)}</td>
        <td>${badge(b.status)}</td>
        <td>${b.total_rows} (${b.valid_rows} / ${b.invalid_rows})</td>
        <td class="num">${b.pending_count}</td>
        <td class="num">${b.authorized_count}</td>
        <td class="num">${formatAmount(b.total_amount)}</td>
        <td>${escapeHtml(b.uploaded_by)}</td>
        <td>${escapeHtml(b.approved_by ?? '-')}</td>
        <td class="actions">
          <button class="small secondary" data-view="${b.id}">View</button>
          <button class="small" data-approve="${b.id}" ${b.status !== 'PENDING' ? 'disabled' : ''}>Approve</button>
        </td>
      </tr>`).join('');
  } catch (err) {
    body.innerHTML = `<tr><td colspan="10" class="empty">${escapeHtml(err.message)}</td></tr>`;
  }
}

async function approveBatch(id) {
  const box = $('#batch-message');
  try {
    const { authorized_count } = await api(`/batches/${id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved_by: $('#checker-name').value }),
    });
    box.innerHTML = message('ok', `Batch #${id} approved. ${authorized_count} transaction(s) moved to AUTHORIZED.`);
  } catch (err) {
    box.innerHTML = message('err', escapeHtml(err.message));
  }
  await Promise.all([loadBatches(), loadAuditLogs()]);
  if (!$('#batch-detail').hidden && $('#batch-detail').dataset.id === String(id)) await viewBatch(id);
}

async function viewBatch(id) {
  const panel = $('#batch-detail');
  try {
    const { batch, transactions, errors } = await api(`/batches/${id}`);
    const rows = transactions.map((t) => `
      <tr>
        <td>${escapeHtml(t.transaction_id)}</td>
        <td>${escapeHtml(t.customer_name)}</td>
        <td>${escapeHtml(t.account_number)}</td>
        <td class="num">${formatAmount(t.amount)}</td>
        <td>${badge(t.status)}</td>
        <td>${formatTime(t.authorized_at)}</td>
      </tr>`).join('') || '<tr><td colspan="6" class="empty">No valid transactions in this batch.</td></tr>';

    panel.dataset.id = String(id);
    panel.innerHTML = `
      <div class="card-head">
        <h2>Batch #${batch.id} &ndash; ${escapeHtml(batch.file_name)} ${badge(batch.status)}</h2>
        <button type="button" class="secondary small" id="close-detail">Close</button>
      </div>
      <p class="hint">Uploaded by <b>${escapeHtml(batch.uploaded_by)}</b> at ${formatTime(batch.uploaded_at)}
        ${batch.approved_by ? ` &middot; Approved by <b>${escapeHtml(batch.approved_by)}</b> at ${formatTime(batch.approved_at)}` : ''}</p>
      <h3>Transactions (${transactions.length})</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>transaction_id</th><th>Customer</th><th>Account</th><th>Amount</th><th>Status</th><th>Authorized at</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      ${renderRowErrors(errors)}`;
    panel.hidden = false;
    $('#close-detail').addEventListener('click', () => { panel.hidden = true; });
    panel.scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    $('#batch-message').innerHTML = message('err', escapeHtml(err.message));
  }
}

$('#batches-body').addEventListener('click', (event) => {
  const btn = event.target.closest('button');
  if (!btn) return;
  if (btn.dataset.view) viewBatch(btn.dataset.view);
  if (btn.dataset.approve) approveBatch(btn.dataset.approve);
});
$('#refresh-batches').addEventListener('click', loadBatches);

// ---------- Audit log ----------
async function loadAuditLogs() {
  const body = $('#audit-body');
  try {
    const { audit_logs } = await api('/audit-logs?limit=50');
    body.innerHTML = audit_logs.map((log) => `
      <tr>
        <td>${formatTime(log.created_at)}</td>
        <td>${escapeHtml(log.action)}</td>
        <td>#${log.entity_id}</td>
        <td>${escapeHtml(log.performed_by)}</td>
        <td class="wrap">${escapeHtml(Object.entries(log.details || {}).map(([k, v]) => `${k}: ${v}`).join(', '))}</td>
      </tr>`).join('') || '<tr><td colspan="5" class="empty">No activity yet.</td></tr>';
  } catch (err) {
    body.innerHTML = `<tr><td colspan="5" class="empty">${escapeHtml(err.message)}</td></tr>`;
  }
}
$('#refresh-audit').addEventListener('click', loadAuditLogs);

loadBatches();
loadAuditLogs();
