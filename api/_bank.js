'use strict';
const crypto = require('crypto');
const { Pool } = require('pg');
let pool, ready;
function getPool() {
  if (pool) return pool;
  const cs = process.env.DATABASE_URL; let ssl;
  try { if (new URL(cs).hostname.includes('neon.tech')) ssl = { rejectUnauthorized: false }; } catch (_) {}
  pool = new Pool({ connectionString: cs, ssl, max: 3 });
  return pool;
}
function passwordMatches(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  return crypto.timingSafeEqual(
    crypto.createHash('sha256').update(provided).digest(),
    crypto.createHash('sha256').update(expected).digest());
}
async function ensure(db) {
  if (!ready) ready = (async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS bank_accounts(
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'current',
      account_number TEXT NOT NULL, balance NUMERIC(14,2) NOT NULL DEFAULT 0,
      frozen BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_transactions(
      id SERIAL PRIMARY KEY, account_id INT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
      type TEXT NOT NULL, amount NUMERIC(14,2) NOT NULL, note TEXT DEFAULT '',
      counterparty TEXT DEFAULT '', balance_after NUMERIC(14,2),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_cards(
      id SERIAL PRIMARY KEY, account_id INT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
      masked TEXT NOT NULL, expiry TEXT NOT NULL, frozen BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'GBP'`);
    await db.query(`ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS sort_code TEXT NOT NULL DEFAULT ''`);
    await db.query(`ALTER TABLE bank_accounts ADD COLUMN IF NOT EXISTS last_interest_month TEXT NOT NULL DEFAULT ''`);
    await db.query(`UPDATE bank_accounts SET sort_code =
      lpad(floor(random()*90+10)::int::text,2,'0') || '-' ||
      lpad(floor(random()*90+10)::int::text,2,'0') || '-' ||
      lpad(floor(random()*90+10)::int::text,2,'0')
      WHERE sort_code IS NULL OR sort_code=''`);
    await db.query(`ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'Other'`);
    await db.query(`ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS online_payments BOOLEAN NOT NULL DEFAULT TRUE`);
    await db.query(`ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS atm BOOLEAN NOT NULL DEFAULT TRUE`);
    await db.query(`ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS contactless BOOLEAN NOT NULL DEFAULT TRUE`);
    await db.query(`ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS monthly_limit NUMERIC(14,2) NOT NULL DEFAULT 1000`);
    await db.query(`ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS full_number TEXT DEFAULT ''`);
    await db.query(`ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS cvv TEXT DEFAULT ''`);
    await db.query(`ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS cardholder TEXT DEFAULT ''`);
    await db.query(`ALTER TABLE bank_cards ADD COLUMN IF NOT EXISTS billing_address TEXT DEFAULT ''`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_goals(
      id SERIAL PRIMARY KEY, name TEXT NOT NULL,
      account_id INT REFERENCES bank_accounts(id) ON DELETE SET NULL,
      target NUMERIC(14,2) NOT NULL, saved NUMERIC(14,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_scheduled(
      id SERIAL PRIMARY KEY, from_account_id INT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
      to_account_id INT REFERENCES bank_accounts(id) ON DELETE SET NULL,
      external_name TEXT DEFAULT '', amount NUMERIC(14,2) NOT NULL,
      frequency TEXT NOT NULL DEFAULT 'monthly', next_date DATE NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_payees(
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, account_number TEXT NOT NULL DEFAULT '',
      sort_code TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_direct_debits(
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, amount NUMERIC(14,2) NOT NULL,
      from_account_id INT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
      day_of_month INT NOT NULL DEFAULT 1, active BOOLEAN NOT NULL DEFAULT TRUE,
      last_run_month TEXT DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_credit_history(
      id SERIAL PRIMARY KEY, score INT NOT NULL, band TEXT NOT NULL,
      snapshot_date DATE NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_loans(
      id SERIAL PRIMARY KEY, account_id INT REFERENCES bank_accounts(id) ON DELETE SET NULL,
      amount NUMERIC(14,2) NOT NULL, term_months INT NOT NULL, purpose TEXT DEFAULT '',
      apr NUMERIC(6,2) NOT NULL DEFAULT 0, monthly_payment NUMERIC(14,2) NOT NULL DEFAULT 0,
      outstanding NUMERIC(14,2) NOT NULL DEFAULT 0, repaid NUMERIC(14,2) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending', reason TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_rewards(
      id SERIAL PRIMARY KEY, points INT NOT NULL, type TEXT NOT NULL DEFAULT 'earn',
      description TEXT DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_notifications(
      id SERIAL PRIMARY KEY, message TEXT NOT NULL, is_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS email_queue(
      id SERIAL PRIMARY KEY, kind TEXT, to_email TEXT, subject TEXT,
      status TEXT, detail TEXT, provider_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(), sent_at TIMESTAMPTZ)`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_budgets(
      id SERIAL PRIMARY KEY, category TEXT NOT NULL UNIQUE,
      monthly_limit NUMERIC(14,2) NOT NULL CHECK (monthly_limit >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`ALTER TABLE bank_goals ADD COLUMN IF NOT EXISTS deadline DATE`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_roundup_settings(
      id INT PRIMARY KEY, enabled BOOLEAN NOT NULL DEFAULT FALSE,
      source_account_id INT REFERENCES bank_accounts(id) ON DELETE SET NULL,
      target_account_id INT REFERENCES bank_accounts(id) ON DELETE SET NULL,
      multiplier INT NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_roundups(
      id SERIAL PRIMARY KEY,
      source_tx_id INT NOT NULL UNIQUE REFERENCES bank_transactions(id) ON DELETE CASCADE,
      source_account_id INT, target_account_id INT,
      amount NUMERIC(14,2) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_alert_rules(
      id SERIAL PRIMARY KEY,
      account_id INT REFERENCES bank_accounts(id) ON DELETE CASCADE,
      threshold NUMERIC(14,2) NOT NULL CHECK (threshold >= 0),
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_disputes(
      id SERIAL PRIMARY KEY,
      transaction_id INT NOT NULL REFERENCES bank_transactions(id) ON DELETE CASCADE,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS bank_payment_requests(
      id SERIAL PRIMARY KEY, title TEXT NOT NULL,
      account_id INT REFERENCES bank_accounts(id) ON DELETE SET NULL,
      total NUMERIC(14,2) NOT NULL, people INT NOT NULL DEFAULT 2,
      per_person NUMERIC(14,2) NOT NULL, paid_count INT NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  })();
  return ready;
}
const num = v => Math.round(parseFloat(v) * 100) / 100;
function validAmount(v) { const a = num(v); return Number.isFinite(a) && a > 0 && a <= 10000000 ? a : null; }
async function getAccount(db, id) {
  const r = await db.query('SELECT * FROM bank_accounts WHERE id=$1', [id]);
  return r.rows[0] || null;
}
/* --- Transactions + row locks (prevent double-spend) ---
   `db` is normally the pg Pool. withTransaction checks out ONE client,
   BEGINs, and every query in fn must go through that client so balance
   check + debit + ledger insert commit or roll back together.
   Nested calls (e.g. runDuePayments -> transfer) join the open
   transaction instead of BEGINning again. */
async function withTransaction(db, fn) {
  if (!db || db._isTxClient || typeof db.connect !== 'function') return fn(db);
  const client = await db.connect();
  client._isTxClient = true;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client._isTxClient = false;
    if (client.release) client.release();
  }
}
/* Run fn in a SAVEPOINT inside an open transaction so a caught failure
   (e.g. a notification insert, or one scheduled payment) does not leave
   the whole transaction aborted. Outside a transaction it just runs fn. */
let _savepointSeq = 0;
async function withSavepoint(db, fn) {
  if (!db || !db._isTxClient) return fn();
  const name = 'sp_' + (++_savepointSeq);
  await db.query('SAVEPOINT ' + name);
  try {
    const result = await fn();
    await db.query('RELEASE SAVEPOINT ' + name);
    return result;
  } catch (e) {
    try { await db.query('ROLLBACK TO SAVEPOINT ' + name); } catch (_) {}
    try { await db.query('RELEASE SAVEPOINT ' + name); } catch (_) {}
    throw e;
  }
}
function validAccountId(id) {
  const n = Math.floor(parseFloat(id));
  return Number.isFinite(n) && n > 0 ? n : null;
}
/* SELECT ... FOR UPDATE: concurrent money moves on the same account
   serialise here, so the balance check below sees the latest balance. */
async function lockAccount(db, id) {
  const n = validAccountId(id);
  if (!n) return null;
  const r = await db.query('SELECT * FROM bank_accounts WHERE id=$1 FOR UPDATE', [n]);
  return r.rows[0] || null;
}
/* Lock several accounts in id order (consistent order = no deadlocks
   between opposite-direction transfers). Returns Map id -> row. */
async function lockAccounts(db, ids) {
  const uniq = [...new Set(ids.map(validAccountId).filter(Boolean))].sort((a, b) => a - b);
  const map = new Map();
  if (!uniq.length) return map;
  const r = await db.query(
    'SELECT * FROM bank_accounts WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [uniq]);
  for (const row of r.rows) map.set(row.id, row);
  return map;
}
async function applyTx(db, account, type, amount, note, counterparty, delta, category) {
  // Relative update + RETURNING: never writes a stale computed balance.
  // Callers still lock the row first so their balance/frozen checks hold.
  const upd = await db.query(
    'UPDATE bank_accounts SET balance = balance + $1 WHERE id=$2 RETURNING balance',
    [delta, account.id]);
  if (!upd.rows[0]) throw err('Account not found');
  const bal = num(parseFloat(upd.rows[0].balance));
  const r = await db.query(
    `INSERT INTO bank_transactions(account_id,type,amount,note,counterparty,balance_after,category)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [account.id, type, amount, note || '', counterparty || '', bal, cleanCategory(category)]);
  return { balance: bal, transaction: r.rows[0] };
}
/* --- Resend notification email (env-ready; Stripe N/A: demo bank, no real money) ---
   Set RESEND_API_KEY + EMAIL_FROM + NOTIFY_EMAIL to send for real. Until then
   every main money movement is recorded in email_queue as queued. Email is
   attempted only AFTER the money transaction commits and never throws, so it
   can never block or fail the transaction. Keys are never returned/logged. */
function integrationsStatus(env) {
  env = env || process.env;
  const resendKey = String(env.RESEND_API_KEY || '').trim();
  const emailFrom = String(env.EMAIL_FROM || '').trim();
  const notifyEmail = String(env.NOTIFY_EMAIL || '').trim();
  return {
    stripeConfigured: false,
    stripeNote: 'Stripe not applicable — demo bank, no real money.',
    resendConfigured: !!resendKey,
    emailFromConfigured: !!emailFrom,
    notifyEmailConfigured: !!notifyEmail,
    emailConfigured: !!(resendKey && emailFrom && notifyEmail),
  };
}
function stripSecrets(text, env) {
  let out = String(text || '');
  for (const k of ['RESEND_API_KEY', 'STRIPE_SECRET_KEY']) {
    const v = String((env || process.env)[k] || '').trim();
    if (v) out = out.split(v).join('[redacted]');
  }
  return out.replace(/re_[A-Za-z0-9_]+/g, '[redacted]')
    .replace(/sk_(test|live)_[A-Za-z0-9]+/g, '[redacted]');
}
function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const EMAIL_KIND_LABELS = { deposit: 'Deposit', withdraw: 'Withdrawal',
  transfer: 'Transfer', pay_payee: 'Payee payment' };
function transactionEmailContent(details) {
  const d = details || {};
  const label = EMAIL_KIND_LABELS[d.kind] || 'Transaction';
  const amount = num(d.amount);
  const currency = d.currency || 'GBP';
  const subject = 'Linn Bank (demo): ' + label + ' of ' + amount + ' ' + currency +
    (d.accountName ? ' — ' + d.accountName : '');
  const lines = [
    label + ' of ' + amount + ' ' + currency +
      (d.accountName ? ' · Account: ' + d.accountName : '') +
      (d.counterparty ? ' · ' + d.counterparty : ''),
    d.balanceAfter === undefined || d.balanceAfter === null ? ''
      : 'Balance after: ' + num(d.balanceAfter) + ' ' + currency,
    d.note ? 'Note: ' + String(d.note).slice(0, 120) : '',
    '',
    'Linn Bank is a demo bank — no real money was moved.',
  ].filter(x => x !== '');
  const text = lines.join('\n');
  const html = '<div style="font-family:system-ui,sans-serif;line-height:1.6"><h2>' +
    escHtml(subject) + '</h2>' + lines.map(l => '<p>' + escHtml(l) + '</p>').join('') + '</div>';
  return { subject, text, html };
}
async function sendNotificationEmail(details, opts) {
  opts = opts || {};
  const env = opts.env || process.env;
  const status = integrationsStatus(env);
  const content = transactionEmailContent(details);
  const base = { configured: status.emailConfigured,
    resendConfigured: status.resendConfigured,
    emailFromConfigured: status.emailFromConfigured,
    notifyEmailConfigured: status.notifyEmailConfigured,
    subject: content.subject };
  const key = String(env.RESEND_API_KEY || '').trim();
  const from = String(env.EMAIL_FROM || '').trim();
  const to = String(env.NOTIFY_EMAIL || '').trim();
  if (!key || !from || !/.+@.+\..+/.test(to)) {
    const detail = 'queued — no mail provider configured';
    return { ...base, configured: false, queued: true, sent: false, detail, note: detail };
  }
  try {
    const fetchImpl = opts.fetchImpl || fetch;
    const r = await fetchImpl('https://api.resend.com/emails', { method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject: content.subject,
        html: content.html, text: content.text }),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(15000) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const detail = 'queued — Resend send failed: ' +
        stripSecrets(j.message || j.name || ('HTTP ' + r.status), env);
      return { ...base, queued: true, sent: false, detail, note: detail };
    }
    const detail = 'Notification email sent via Resend.';
    return { ...base, queued: false, sent: true, providerId: j.id || null, detail, note: detail };
  } catch (e) {
    const detail = 'queued — Resend unreachable: ' + stripSecrets(e && e.message, env);
    return { ...base, queued: true, sent: false, detail, note: detail };
  }
}
async function recordEmail(db, details, result, opts) {
  if (!db || typeof db.query !== 'function') return null;
  const env = (opts && opts.env) || process.env;
  const to = String(env.NOTIFY_EMAIL || '').trim();
  try {
    const r = await withSavepoint(db, () => db.query(
      `INSERT INTO email_queue(kind,to_email,subject,status,detail,provider_id,sent_at)
       VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $7 THEN now() ELSE NULL END) RETURNING id`,
      [(details && details.kind) || null, to || null, result.subject || null,
       result.sent ? 'sent' : 'queued', String(result.detail || '').slice(0, 500),
       result.providerId || null, !!result.sent]));
    return r.rows[0] ? r.rows[0].id : null;
  } catch (_) { return null; }
}
/* Send (or queue) + record in email_queue. Never throws. */
async function notifyByEmail(db, details, opts) {
  try {
    const result = await sendNotificationEmail(details, opts);
    const queueId = await recordEmail(db, details, result, opts);
    return { ...result, queueId };
  } catch (e) {
    const detail = 'queued — email notification failed: ' +
      stripSecrets(e && e.message, opts && opts.env);
    return { configured: false, queued: true, sent: false, detail, note: detail, queueId: null };
  }
}
async function emailQueueStats(db) {
  try {
    const r = await db.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status='queued')::int AS queued,
              COUNT(*) FILTER (WHERE status='sent')::int AS sent
       FROM email_queue`);
    const row = r.rows[0] || {};
    return { queued: row.queued || 0, sent: row.sent || 0, total: row.total || 0 };
  } catch (_) { return { queued: 0, sent: 0, total: 0 }; }
}
/* Email only for top-level movements: nested calls (scheduled payments run
   inside another transaction) skip it, so mail is never sent for a movement
   that later rolls back, and the fetch never holds account row locks. */
async function emailAfterMovement(db, details, opts) {
  if (!db || db._isTxClient || (opts && opts.email === false)) return null;
  return notifyByEmail(db, details, opts);
}
async function deposit(db, id, amount, note, category, opts) {
  let details;
  const r = await withTransaction(db, async tx => {
    const a = await lockAccount(tx, id); if (!a) throw err('Account not found');
    if (a.frozen) throw err('Account is frozen');
    const out = await applyTx(tx, a, 'deposit', amount, note, '', amount, category || 'Income');
    await notify(tx, 'Deposit of ' + amount + ' ' + (a.currency || 'GBP') + ' into ' + a.name);
    details = { kind: 'deposit', amount, currency: a.currency || 'GBP',
      accountName: a.name, balanceAfter: out.balance, note };
    return out;
  });
  const email = await emailAfterMovement(db, details, opts);
  if (email) r.email = email;
  return r;
}
async function withdraw(db, id, amount, note, category, opts) {
  let details;
  const r = await withTransaction(db, async tx => {
    const a = await lockAccount(tx, id); if (!a) throw err('Account not found');
    if (a.frozen) throw err('Account is frozen');
    if (parseFloat(a.balance) < amount) throw err('Insufficient balance');
    const out = await applyTx(tx, a, 'withdraw', amount, note, '', -amount, category);
    await earnPoints(tx, amount, a.currency, 'Withdrawal');
    await notify(tx, 'Withdrawal of ' + amount + ' ' + (a.currency || 'GBP') + ' from ' + a.name);
    details = { kind: 'withdraw', amount, currency: a.currency || 'GBP',
      accountName: a.name, balanceAfter: out.balance, note };
    return out;
  });
  const email = await emailAfterMovement(db, details, opts);
  if (email) r.email = email;
  return r;
}
async function transfer(db, fromId, toId, amount, note, category, opts) {
  if (validAccountId(fromId) && validAccountId(fromId) === validAccountId(toId))
    throw err('Choose two different accounts');
  let details;
  const r = await withTransaction(db, async tx => {
    // Both rows locked (id order) before either balance moves: the debit
    // and credit commit together or not at all.
    const locked = await lockAccounts(tx, [fromId, toId]);
    const from = locked.get(validAccountId(fromId)), to = locked.get(validAccountId(toId));
    if (!from || !to) throw err('Account not found');
    if (from.frozen || to.frozen) throw err('One of the accounts is frozen');
    if (parseFloat(from.balance) < amount) throw err('Insufficient balance');
    const out = await applyTx(tx, from, 'transfer_out', amount, note, to.name, -amount, category || 'Savings');
    const into = await applyTx(tx, to, 'transfer_in', amount, note, from.name, amount, category || 'Savings');
    await notify(tx, 'Transfer of ' + amount + ' from ' + from.name + ' to ' + to.name);
    details = { kind: 'transfer', amount, currency: from.currency || 'GBP',
      accountName: from.name, counterparty: 'to ' + to.name,
      balanceAfter: out.balance, note };
    return { from: out, to: into };
  });
  const email = await emailAfterMovement(db, details, opts);
  if (email) r.email = email;
  return r;
}
function err(m) { const e = new Error(m); e.user = true; return e; }
const RATES = { GBP: 1, USD: 0.79, EUR: 0.85 }; // demo rates: GBP per 1 unit
const CATEGORIES = ['Income','Food','Transport','Shopping','Bills','Health','Education','Entertainment','Savings','Other'];
const INFLOW = ['deposit','transfer_in','interest','reward','loan'];
const OUTFLOW = ['withdraw','transfer_out','goal','payee','direct_debit','loan_repayment'];
function cleanCategory(c) { return CATEGORIES.includes(c) ? c : 'Other'; }
function cleanCurrency(c) { return RATES[c] ? c : 'GBP'; }
async function notify(db, message) {
  try {
    await withSavepoint(db, () => db.query(
      'INSERT INTO bank_notifications(message) VALUES($1)', [String(message).slice(0, 300)]));
  } catch (_) {}
}
function genSortCode() {
  const part = () => String(Math.floor(10 + Math.random() * 90));
  return part() + '-' + part() + '-' + part();
}
function acctRow(a) {
  const balance = parseFloat(a.balance), currency = a.currency || 'GBP';
  return { id: a.id, name: a.name, type: a.type, accountNumber: a.account_number,
    sortCode: a.sort_code || '',
    balance, currency, balanceGBP: num(balance * (RATES[currency] || 1)),
    projectedYearlyInterest: a.type === 'savings' ? num(balance * 0.04) : 0,
    frozen: a.frozen, createdAt: a.created_at };
}
function goalRow(g, todayStr) {
  const target = parseFloat(g.target), saved = parseFloat(g.saved);
  const deadline = g.deadline
    ? (g.deadline instanceof Date ? g.deadline.toISOString().slice(0, 10)
      : String(g.deadline).slice(0, 10)) : null;
  let daysLeft = null, monthlyNeeded = null;
  if (deadline) {
    const today = todayStr || new Date().toISOString().slice(0, 10);
    daysLeft = Math.round((Date.parse(deadline + 'T00:00:00Z')
      - Date.parse(today + 'T00:00:00Z')) / 86400000);
    const remaining = Math.max(0, target - saved);
    // Months left (min 1) so an overdue goal shows the full amount needed now.
    monthlyNeeded = remaining > 0
      ? num(remaining / Math.max(1, Math.ceil(daysLeft / 30))) : 0;
  }
  return { id: g.id, name: g.name, accountId: g.account_id, target, saved,
    percent: target > 0 ? Math.min(100, Math.round(saved / target * 100)) : 0,
    reached: saved >= target, deadline, daysLeft, monthlyNeeded,
    createdAt: g.created_at };
}
function scheduledRow(s) {
  return { id: s.id, fromAccountId: s.from_account_id, toAccountId: s.to_account_id,
    externalName: s.external_name, amount: parseFloat(s.amount), frequency: s.frequency,
    nextDate: s.next_date instanceof Date ? s.next_date.toISOString().slice(0, 10) : String(s.next_date).slice(0, 10),
    active: s.active, createdAt: s.created_at };
}
function cardRow(c) {
  return { id: c.id, accountId: c.account_id, masked: c.masked, expiry: c.expiry, frozen: c.frozen,
    onlinePayments: c.online_payments !== false, atm: c.atm !== false,
    contactless: c.contactless !== false,
    monthlyLimit: c.monthly_limit === undefined ? 1000 : parseFloat(c.monthly_limit) };
}
function txRow(t) {
  return { id: t.id, accountId: t.account_id, type: t.type, amount: parseFloat(t.amount),
    note: t.note, counterparty: t.counterparty, category: t.category || 'Other',
    balanceAfter: t.balance_after === null ? null : parseFloat(t.balance_after), createdAt: t.created_at };
}
async function summary(db) {
  const a = await db.query('SELECT * FROM bank_accounts ORDER BY id');
  const month = new Date().toISOString().slice(0, 7);
  const s = await db.query(
    `SELECT COALESCE(SUM(amount) FILTER (WHERE type IN ('deposit','transfer_in','interest','reward','loan')),0) AS inflow,
            COALESCE(SUM(amount) FILTER (WHERE type IN ('withdraw','transfer_out','goal','payee','direct_debit','loan_repayment')),0) AS outflow
     FROM bank_transactions WHERE to_char(created_at,'YYYY-MM')=$1`, [month]);
  const accounts = a.rows.map(acctRow);
  return { totalBalance: num(accounts.reduce((x, y) => x + y.balanceGBP, 0)),
    rates: RATES, categories: CATEGORIES,
    accountsCount: accounts.length, month,
    monthIn: parseFloat(s.rows[0].inflow), monthOut: parseFloat(s.rows[0].outflow), accounts };
}
async function analytics(db) {
  const month = new Date().toISOString().slice(0, 7);
  const cat = await db.query(
    `SELECT COALESCE(category,'Other') AS category, SUM(amount) AS total FROM bank_transactions
     WHERE type IN ('withdraw','transfer_out','goal','payee','direct_debit','loan_repayment') AND to_char(created_at,'YYYY-MM')=$1
     GROUP BY category ORDER BY total DESC`, [month]);
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(); d.setMonth(d.getMonth() - i);
    months.push(d.toISOString().slice(0, 7));
  }
  const hist = await db.query(
    `SELECT to_char(created_at,'YYYY-MM') AS m,
       COALESCE(SUM(amount) FILTER (WHERE type IN ('deposit','transfer_in','interest','reward','loan')),0) AS inflow,
       COALESCE(SUM(amount) FILTER (WHERE type IN ('withdraw','transfer_out','goal','payee','direct_debit','loan_repayment')),0) AS outflow
     FROM bank_transactions WHERE to_char(created_at,'YYYY-MM') = ANY($1) GROUP BY m`, [months]);
  const byMonth = Object.fromEntries(hist.rows.map(r => [r.m, r]));
  return { month,
    categoryOutflows: cat.rows.map(r => ({ category: r.category, total: parseFloat(r.total) })),
    last6Months: months.map(m => ({ month: m,
      in: byMonth[m] ? parseFloat(byMonth[m].inflow) : 0,
      out: byMonth[m] ? parseFloat(byMonth[m].outflow) : 0 })) };
}
async function addToGoal(db, goalId, amount) {
  return withTransaction(db, async tx => {
    const r = await tx.query('SELECT * FROM bank_goals WHERE id=$1 FOR UPDATE', [goalId]);
    const g = r.rows[0]; if (!g) throw err('Goal not found');
    if (!g.account_id) throw err('Goal has no linked account');
    const a = await lockAccount(tx, g.account_id); if (!a) throw err('Account not found');
    if (a.frozen) throw err('Account is frozen');
    if (parseFloat(a.balance) < amount) throw err('Insufficient balance');
    await applyTx(tx, a, 'goal', amount, 'Savings goal: ' + g.name, '', -amount, 'Savings');
    const upd = await tx.query('UPDATE bank_goals SET saved=saved+$1 WHERE id=$2 RETURNING *', [amount, goalId]);
    const goal = goalRow(upd.rows[0]);
    await notify(tx, goal.reached ? 'Savings goal reached: ' + g.name + ' 🎉'
      : 'Added ' + amount + ' to goal ' + g.name + ' (' + goal.percent + '%)');
    return { goal };
  });
}
function advanceDate(dateStr, frequency) {
  const d = new Date(dateStr + 'T00:00:00Z');
  if (frequency === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
}
async function runDuePayments(db) {
  const today = new Date().toISOString().slice(0, 10);
  const due = await db.query(
    'SELECT id FROM bank_scheduled WHERE active=TRUE AND next_date <= $1 ORDER BY next_date, id', [today]);
  const results = [];
  for (const { id } of due.rows) {
    // One transaction per payment: lock the scheduled row, re-check it is
    // still due (a concurrent run-due may have claimed it), move the money
    // and advance next_date atomically -> a payment can never run twice
    // for the same due date. As before, next_date advances even on
    // failure (e.g. insufficient balance), so it is not retried until the
    // next period; the SAVEPOINT undoes any partial money move first.
    const outcome = await withTransaction(db, async tx => {
      const r = await tx.query('SELECT * FROM bank_scheduled WHERE id=$1 FOR UPDATE', [id]);
      const s = r.rows[0];
      if (!s || !s.active || scheduledRow(s).nextDate > today) return null; // already claimed
      const amount = parseFloat(s.amount);
      let result;
      try {
        await withSavepoint(tx, async () => {
          if (s.to_account_id) await transfer(tx, s.from_account_id, s.to_account_id, amount, 'Scheduled payment', 'Bills');
          else await withdraw(tx, s.from_account_id, amount, 'Scheduled payment to ' + (s.external_name || 'external'), 'Bills');
        });
        await notify(tx, 'Scheduled payment of ' + amount + ' sent' +
          (s.external_name ? ' to ' + s.external_name : ''));
        result = { id: s.id, ok: true };
      } catch (e) {
        await notify(tx, 'Scheduled payment of ' + amount + ' failed: ' + e.message);
        result = { id: s.id, ok: false, error: e.message };
      }
      await tx.query('UPDATE bank_scheduled SET next_date=$1 WHERE id=$2',
        [advanceDate(scheduledRow(s).nextDate, s.frequency), s.id]);
      return result;
    });
    if (outcome) results.push(outcome);
  }
  return { ran: results.length, results };
}
async function applyInterest(db, ratePercent, monthOverride) {
  const rate = Number.isFinite(ratePercent) && ratePercent >= 0 && ratePercent <= 50 ? ratePercent : 4;
  // Once per account per calendar month (UTC): last_interest_month is set
  // in the same transaction as the credit, under the account row lock, so
  // repeat/concurrent apply_interest calls in a month credit nothing more.
  const month = /^\d{4}-\d{2}$/.test(monthOverride || '')
    ? monthOverride : new Date().toISOString().slice(0, 7);
  return withTransaction(db, async tx => {
    const r = await tx.query(
      "SELECT * FROM bank_accounts WHERE type='savings' AND frozen=FALSE AND balance>0 ORDER BY id FOR UPDATE");
    const credited = [], skipped = [];
    for (const a of r.rows) {
      if ((a.last_interest_month || '') === month) {
        skipped.push({ accountId: a.id, name: a.name, reason: 'Interest already applied for ' + month });
        continue;
      }
      const amount = num(parseFloat(a.balance) * rate / 100 / 12);
      if (amount <= 0) continue; // not marked: may credit later this month if balance grows
      await applyTx(tx, a, 'interest', amount, 'Monthly interest at ' + rate + '% APR (demo)', '', amount, 'Income');
      await tx.query('UPDATE bank_accounts SET last_interest_month=$1 WHERE id=$2', [month, a.id]);
      await notify(tx, 'Interest of ' + amount + ' credited to ' + a.name);
      credited.push({ accountId: a.id, name: a.name, amount });
    }
    return { rate, month, credited, skipped,
      total: num(credited.reduce((x, y) => x + y.amount, 0)) };
  });
}

/* --- Card details (DEMO only) --- */
function genCardNumber() {
  let n = '4';
  for (let i = 0; i < 15; i++) n += Math.floor(Math.random() * 10);
  return n;
}
function formatCardNumber(n) { return String(n).replace(/(\d{4})(?=\d)/g, '$1 '); }
async function cardDetails(db, cardId) {
  const r = await db.query('SELECT * FROM bank_cards WHERE id=$1', [cardId]);
  let c = r.rows[0]; if (!c) throw err('Card not found');
  if (!c.full_number || !c.cvv) {
    const full = genCardNumber();
    const cvv = String(Math.floor(100 + Math.random() * 900));
    const acct = await getAccount(db, c.account_id);
    const upd = await db.query(
      `UPDATE bank_cards SET full_number=$1, cvv=$2, masked=$3,
         cardholder=COALESCE(NULLIF(cardholder,''),$4),
         billing_address=COALESCE(NULLIF(billing_address,''),$5)
       WHERE id=$6 RETURNING *`,
      [full, cvv, '•••• •••• •••• ' + full.slice(-4),
       acct ? acct.name : 'Linn',
       'Demo address — 1 Example Street, London', cardId]);
    c = upd.rows[0];
  }
  const acct = await getAccount(db, c.account_id);
  return { id: c.id, accountId: c.account_id, accountName: acct ? acct.name : '',
    number: formatCardNumber(c.full_number), masked: c.masked,
    expiry: c.expiry, cvv: c.cvv,
    cardholder: c.cardholder || (acct ? acct.name : 'Linn'),
    billingAddress: c.billing_address || 'Demo address — 1 Example Street, London',
    sortCode: acct ? (acct.sort_code || '') : '',
    accountNumber: acct ? acct.account_number : '',
    frozen: c.frozen, demo: true,
    note: 'DEMO card — not a real payment card. Do not use for real purchases.' };
}

/* --- Payees, direct debits, credit score, loans, rewards --- */
function pointsForAmount(amount, currency) {
  return Math.floor(Math.abs(parseFloat(amount) || 0) * (RATES[currency] || 1));
}
async function earnPoints(db, amount, currency, description) {
  const points = pointsForAmount(amount, currency);
  if (points <= 0) return 0;
  try {
    await withSavepoint(db, () => db.query(
      'INSERT INTO bank_rewards(points,type,description) VALUES($1,$2,$3)',
      [points, 'earn', String(description || 'Spending').slice(0, 120)]));
  } catch (_) { return 0; }
  return points;
}
async function rewardsBalance(db) {
  const r = await db.query('SELECT COALESCE(SUM(points),0)::int AS pts FROM bank_rewards');
  return r.rows[0].pts;
}
function rewardRow(r) {
  return { id: r.id, points: r.points, type: r.type, description: r.description, createdAt: r.created_at };
}
async function getRewards(db, limit) {
  const pts = await rewardsBalance(db);
  const r = await db.query('SELECT * FROM bank_rewards ORDER BY id DESC LIMIT $1',
    [Math.min(100, Math.max(1, parseInt(limit) || 30))]);
  return { points: pts, cashbackValue: num(pts / 100),
    rate: '1 point per £1 spent · 100 points = £1 cashback (demo)',
    history: r.rows.map(rewardRow) };
}
async function redeemRewards(db, accountId, points) {
  const pts = Math.floor(parseFloat(points));
  if (!Number.isFinite(pts) || pts <= 0) throw err('Points must be more than 0');
  return withTransaction(db, async tx => {
    // Points are a single shared balance (not per-account), so serialise
    // redeems with an advisory lock held to commit: two concurrent
    // redeems cannot both pass the points check.
    await tx.query('SELECT pg_advisory_xact_lock(727001)');
    const balance = await rewardsBalance(tx);
    if (balance < pts) throw err('Not enough points (you have ' + balance + ')');
    const a = await lockAccount(tx, accountId); if (!a) throw err('Account not found');
    if (a.frozen) throw err('Account is frozen');
    const cash = num(pts / 100);
    await tx.query('INSERT INTO bank_rewards(points,type,description) VALUES($1,$2,$3)',
      [-pts, 'redeem', 'Redeemed for £' + cash + ' cashback']);
    const r = await applyTx(tx, a, 'reward', cash, 'Cashback: ' + pts + ' points redeemed', '', cash, 'Income');
    await notify(tx, 'Cashback of £' + cash + ' credited to ' + a.name + ' (' + pts + ' points)');
    return { pointsRedeemed: pts, cashback: cash, pointsBalance: balance - pts, balance: r.balance };
  });
}
function payeeRow(p) {
  return { id: p.id, name: p.name, accountNumber: p.account_number, sortCode: p.sort_code, createdAt: p.created_at };
}
async function payPayee(db, payeeId, fromId, amount, note, opts) {
  let details;
  const r = await withTransaction(db, async tx => {
    const pr = await tx.query('SELECT * FROM bank_payees WHERE id=$1', [payeeId]);
    const payee = pr.rows[0]; if (!payee) throw err('Payee not found');
    const a = await lockAccount(tx, fromId); if (!a) throw err('Account not found');
    if (a.frozen) throw err('Account is frozen');
    if (parseFloat(a.balance) < amount) throw err('Insufficient balance');
    const out = await applyTx(tx, a, 'payee', amount, note || ('Payment to ' + payee.name),
      payee.name, -amount, 'Bills');
    const points = await earnPoints(tx, amount, a.currency, 'Payment to ' + payee.name);
    await notify(tx, 'Paid ' + amount + ' ' + (a.currency || 'GBP') + ' to ' + payee.name +
      (points ? ' · +' + points + ' points' : ''));
    details = { kind: 'pay_payee', amount, currency: a.currency || 'GBP',
      accountName: a.name, counterparty: 'to ' + payee.name,
      balanceAfter: out.balance, note };
    return { balance: out.balance, payee: payeeRow(payee), pointsEarned: points };
  });
  const email = await emailAfterMovement(db, details, opts);
  if (email) r.email = email;
  return r;
}
function directDebitRow(d) {
  return { id: d.id, name: d.name, amount: parseFloat(d.amount),
    fromAccountId: d.from_account_id, dayOfMonth: d.day_of_month,
    active: d.active, lastRunMonth: d.last_run_month || '', createdAt: d.created_at };
}
function ddDue(dd, todayStr) {
  if (!dd.active) return false;
  const month = todayStr.slice(0, 7);
  if ((dd.last_run_month || '') === month) return false;
  const [y, m, day] = todayStr.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const effectiveDay = Math.min(dd.day_of_month, lastDay);
  return day >= effectiveDay;
}
async function runDirectDebits(db, todayStr) {
  const today = todayStr || new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const all = await db.query('SELECT id FROM bank_direct_debits WHERE active=TRUE ORDER BY day_of_month, id');
  const results = [];
  for (const { id } of all.rows) {
    // One transaction per debit: lock the direct-debit row, re-check due
    // (last_run_month) under the lock, debit + claim the month atomically
    // -> concurrent runs cannot collect the same month twice. As before,
    // last_run_month is set even on failure; the SAVEPOINT undoes any
    // partial debit first.
    const outcome = await withTransaction(db, async tx => {
      const r = await tx.query('SELECT * FROM bank_direct_debits WHERE id=$1 FOR UPDATE', [id]);
      const d = r.rows[0];
      if (!d || !ddDue(d, today)) return null; // not due / already claimed
      const amount = parseFloat(d.amount);
      let result;
      try {
        const points = await withSavepoint(tx, async () => {
          const a = await lockAccount(tx, d.from_account_id);
          if (!a) throw err('Account not found');
          if (a.frozen) throw err('Account is frozen');
          if (parseFloat(a.balance) < amount) throw err('Insufficient balance');
          await applyTx(tx, a, 'direct_debit', amount, 'Direct debit: ' + d.name, d.name, -amount, 'Bills');
          return earnPoints(tx, amount, a.currency, 'Direct debit: ' + d.name);
        });
        await notify(tx, 'Direct debit ' + d.name + ' of ' + amount + ' paid' +
          (points ? ' · +' + points + ' points' : ''));
        result = { id: d.id, name: d.name, ok: true, pointsEarned: points };
      } catch (e) {
        await notify(tx, 'Direct debit ' + d.name + ' of ' + amount + ' failed: ' + e.message);
        result = { id: d.id, name: d.name, ok: false, error: e.message };
      }
      await tx.query('UPDATE bank_direct_debits SET last_run_month=$1 WHERE id=$2', [month, d.id]);
      return result;
    });
    if (outcome) results.push(outcome);
  }
  return { ran: results.length, results };
}
function scoreBand(score) {
  return score >= 800 ? 'Excellent' : score >= 670 ? 'Good' : score >= 580 ? 'Fair'
    : score >= 450 ? 'Poor' : 'Very poor';
}
function computeScoreFromStats(st) {
  const factors = [];
  const add = (label, points, detail) => factors.push({ label, points: Math.round(points), detail });
  add('Base score', 450, 'Starting point for every demo profile');
  add('Accounts held', Math.min(st.accountsCount, 4) * 25, st.accountsCount + ' account(s)');
  const balPts = st.totalBalanceGBP >= 10000 ? 150 : st.totalBalanceGBP >= 1000 ? 100
    : st.totalBalanceGBP >= 100 ? 50 : st.totalBalanceGBP > 0 ? 20 : 0;
  add('Total balance', balPts, '£' + num(st.totalBalanceGBP) + ' across accounts (GBP)');
  if (st.goalsCount > 0)
    add('Savings goals progress', st.goalsAvgPercent, st.goalsCount + ' goal(s), average ' +
      Math.round(st.goalsAvgPercent) + '% funded');
  add('Regular payments set up', Math.min(st.regularPayments, 4) * 15,
    st.regularPayments + ' scheduled payment(s)/direct debit(s)');
  if (st.failedPayments > 0)
    add('Failed payments', -Math.min(st.failedPayments * 20, 100),
      st.failedPayments + ' failed payment notification(s)');
  add('Account history', Math.min(st.oldestAccountDays, 365) / 365 * 80,
    st.oldestAccountDays + ' day(s) since first account');
  add('Activity', Math.min(st.transactionCount, 50), st.transactionCount + ' transaction(s)');
  if (st.activeLoans > 0)
    add('Outstanding loans', -Math.min(st.activeLoans * 30, 90), st.activeLoans + ' active loan(s)');
  if (st.repaidLoans > 0)
    add('Loans repaid', Math.min(st.repaidLoans * 40, 80), st.repaidLoans + ' loan(s) fully repaid');
  const score = Math.max(0, Math.min(999,
    Math.round(factors.reduce((x, f) => x + f.points, 0))));
  return { score, band: scoreBand(score), factors };
}
async function creditScore(db) {
  const sum = await summary(db);
  const goals = await db.query('SELECT * FROM bank_goals');
  const goalRows = goals.rows.map(goalRow);
  const sched = await db.query('SELECT COUNT(*)::int AS n FROM bank_scheduled WHERE active=TRUE');
  const dds = await db.query('SELECT COUNT(*)::int AS n FROM bank_direct_debits WHERE active=TRUE');
  const failed = await db.query(
    "SELECT COUNT(*)::int AS n FROM bank_notifications WHERE message LIKE '%failed%'");
  const tx = await db.query('SELECT COUNT(*)::int AS n FROM bank_transactions');
  const loans = await db.query('SELECT status, COUNT(*)::int AS n FROM bank_loans GROUP BY status');
  const loanCount = st => (loans.rows.find(r => r.status === st) || { n: 0 }).n;
  const oldest = sum.accounts.reduce((min, a) =>
    a.createdAt && (!min || new Date(a.createdAt) < min) ? new Date(a.createdAt) : min, null);
  const result = computeScoreFromStats({
    accountsCount: sum.accountsCount, totalBalanceGBP: sum.totalBalance,
    goalsCount: goalRows.length,
    goalsAvgPercent: goalRows.length
      ? goalRows.reduce((x, g) => x + g.percent, 0) / goalRows.length : 0,
    regularPayments: sched.rows[0].n + dds.rows[0].n,
    failedPayments: failed.rows[0].n,
    oldestAccountDays: oldest ? Math.max(0, Math.floor((Date.now() - oldest) / 86400000)) : 0,
    transactionCount: tx.rows[0].n,
    activeLoans: loanCount('active'), repaidLoans: loanCount('repaid'),
  });
  try {
    await withSavepoint(db, () => db.query(
      `INSERT INTO bank_credit_history(score,band,snapshot_date) VALUES($1,$2,CURRENT_DATE)
       ON CONFLICT (snapshot_date) DO NOTHING`, [result.score, result.band]));
  } catch (_) {}
  const hist = await db.query(
    'SELECT score, band, snapshot_date FROM bank_credit_history ORDER BY snapshot_date DESC LIMIT 30');
  result.history = hist.rows.map(h => ({ score: h.score, band: h.band,
    date: h.snapshot_date instanceof Date ? h.snapshot_date.toISOString().slice(0, 10)
      : String(h.snapshot_date).slice(0, 10) })).reverse();
  result.note = 'Demo credit score (0–999) from app behaviour — not a real credit score.';
  return result;
}
function loanRow(l) {
  const monthly = parseFloat(l.monthly_payment), outstanding = parseFloat(l.outstanding);
  return { id: l.id, accountId: l.account_id, amount: parseFloat(l.amount),
    termMonths: l.term_months, purpose: l.purpose, apr: parseFloat(l.apr),
    monthlyPayment: monthly, outstanding, repaid: parseFloat(l.repaid || 0),
    totalRepayable: num(monthly * l.term_months),
    paymentsRemaining: monthly > 0 ? Math.ceil(outstanding / monthly) : 0,
    status: l.status, reason: l.reason, createdAt: l.created_at };
}
function loanDecision(score, amount, totalBalanceGBP) {
  if (score < 580)
    return { approved: false, reason: 'Credit score ' + score + ' is below the 580 minimum (demo).' };
  const limit = Math.max(500, totalBalanceGBP * 2);
  if (amount > limit)
    return { approved: false, reason: 'Amount exceeds your demo limit of £' + num(limit) +
      ' (based on total balance).' };
  const apr = score >= 800 ? 5.9 : score >= 670 ? 9.9 : 14.9;
  return { approved: true, apr, reason: 'Approved based on credit score ' + score + ' (demo).' };
}
async function applyLoan(db, accountId, amount, termMonths, purpose) {
  const term = Math.floor(parseFloat(termMonths));
  if (!Number.isFinite(term) || term < 1 || term > 60) throw err('Term must be 1–60 months');
  return withTransaction(db, async tx => {
    await tx.query('SELECT pg_advisory_xact_lock(727002)');
    const a = await lockAccount(tx, accountId); if (!a) throw err('Account not found');
    if (a.frozen) throw err('Account is frozen');
    const cs = await creditScore(tx);
    const sum = await summary(tx);
    const decision = loanDecision(cs.score, amount, sum.totalBalance);
    let monthly = 0, outstanding = 0, status = 'rejected';
    if (decision.approved) {
      const r = decision.apr / 100 / 12;
      monthly = num(amount * r / (1 - Math.pow(1 + r, -term)));
      outstanding = num(monthly * term);
      status = 'active';
    }
    const ins = await tx.query(
      `INSERT INTO bank_loans(account_id,amount,term_months,purpose,apr,monthly_payment,outstanding,status,reason)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [a.id, amount, term, String(purpose || '').slice(0, 120),
       decision.apr || 0, monthly, outstanding, status, decision.reason]);
    const loan = loanRow(ins.rows[0]);
    if (decision.approved) {
      await applyTx(tx, a, 'loan', amount, 'Loan approved: ' + (purpose || 'personal loan'),
        '', amount, 'Income');
      await notify(tx, 'Loan of £' + amount + ' approved and paid into ' + a.name +
        ' · £' + monthly + '/month for ' + term + ' months');
    } else {
      await notify(tx, 'Loan application for £' + amount + ' declined: ' + decision.reason);
    }
    return { loan, creditScore: cs.score };
  });
}
async function repayLoan(db, loanId, amount) {
  return withTransaction(db, async tx => {
    // Lock loan row then account row: concurrent repayments serialise, so
    // outstanding/balance are re-read fresh and can't be over-repaid.
    const r = await tx.query('SELECT * FROM bank_loans WHERE id=$1 FOR UPDATE', [loanId]);
    const loan = r.rows[0]; if (!loan) throw err('Loan not found');
    if (loan.status !== 'active') throw err('Loan is not active');
    const outstanding = parseFloat(loan.outstanding);
    const pay = Math.min(amount, outstanding);
    const a = await lockAccount(tx, loan.account_id); if (!a) throw err('Account not found');
    if (a.frozen) throw err('Account is frozen');
    if (parseFloat(a.balance) < pay) throw err('Insufficient balance');
    await applyTx(tx, a, 'loan_repayment', pay, 'Loan repayment', '', -pay, 'Bills');
    const newOutstanding = num(outstanding - pay);
    const upd = await tx.query(
      'UPDATE bank_loans SET outstanding=$1, repaid=repaid+$2, status=$3 WHERE id=$4 RETURNING *',
      [newOutstanding, pay, newOutstanding <= 0 ? 'repaid' : 'active', loanId]);
    const points = await earnPoints(tx, pay, a.currency, 'Loan repayment');
    await notify(tx, newOutstanding <= 0
      ? 'Loan fully repaid 🎉' : 'Loan repayment of £' + pay + ' · £' + newOutstanding + ' remaining');
    return { loan: loanRow(upd.rows[0]), paid: pay, pointsEarned: points };
  });
}

/* --- Category budgets (monthly limit vs this month's outflows) --- */
function budgetRow(b, spent) {
  const limit = parseFloat(b.monthly_limit);
  const used = num(spent || 0);
  return { id: b.id, category: b.category, monthlyLimit: limit, spent: used,
    remaining: num(limit - used),
    percent: limit > 0 ? Math.min(999, Math.round(used / limit * 100)) : 0,
    overBudget: limit > 0 && used > limit,
    nearLimit: limit > 0 && used <= limit && used >= limit * 0.8,
    createdAt: b.created_at, updatedAt: b.updated_at };
}
async function getBudgets(db) {
  const r = await db.query('SELECT * FROM bank_budgets ORDER BY category');
  const month = new Date().toISOString().slice(0, 7);
  const spent = await db.query(
    `SELECT COALESCE(category,'Other') AS category, SUM(amount) AS total
     FROM bank_transactions
     WHERE type IN ('withdraw','transfer_out','goal','payee','direct_debit','loan_repayment')
       AND to_char(created_at,'YYYY-MM')=$1 GROUP BY category`, [month]);
  const byCat = Object.fromEntries(spent.rows.map(x => [x.category, parseFloat(x.total)]));
  return { month, categories: CATEGORIES,
    budgets: r.rows.map(b => budgetRow(b, byCat[b.category] || 0)) };
}
async function setBudget(db, category, limit) {
  if (!CATEGORIES.includes(category)) throw err('Unknown category');
  const n = num(limit);
  if (!Number.isFinite(n) || n < 0 || n > 10000000)
    throw err('Monthly limit must be 0 or more');
  if (n === 0) { // 0 clears the budget
    await db.query('DELETE FROM bank_budgets WHERE category=$1', [category]);
    return { category, monthlyLimit: 0, removed: true };
  }
  const r = await db.query(
    `INSERT INTO bank_budgets(category,monthly_limit) VALUES($1,$2)
     ON CONFLICT (category) DO UPDATE SET monthly_limit=$2, updated_at=now()
     RETURNING *`, [category, n]);
  await notify(db, 'Budget set: ' + category + ' £' + n + '/month');
  return { budget: budgetRow(r.rows[0], 0) };
}
async function deleteBudget(db, id) {
  const r = await db.query('DELETE FROM bank_budgets WHERE id=$1 RETURNING id', [id]);
  if (!r.rows[0]) throw err('Budget not found');
  return { deleted: r.rows[0].id };
}

/* --- Cashflow forecast: known outflows over the next N days (demo) --- */
function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/* Next date a direct debit (day_of_month) is due on/after todayStr,
   honouring last_run_month and short months (mirrors ddDue). */
function nextDirectDebitDate(dd, todayStr) {
  for (let offset = 0; offset <= 1; offset++) {
    const base = new Date(Date.UTC(
      Number(todayStr.slice(0, 4)), Number(todayStr.slice(5, 7)) - 1 + offset, 1));
    const y = base.getUTCFullYear(), m = base.getUTCMonth() + 1;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const day = Math.min(dd.day_of_month, lastDay);
    const date = y + '-' + String(m).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    if ((dd.last_run_month || '') === date.slice(0, 7)) continue; // already collected
    // Due today or overdue this month: runDirectDebits would collect it now.
    if (date < todayStr && offset === 0) return todayStr;
    if (date >= todayStr) return date;
  }
  return null;
}
function forecastItems({ scheduled = [], directDebits = [], loans = [] }, todayStr, days) {
  const horizon = addDays(todayStr, days);
  const items = [];
  for (const s of scheduled) {
    if (!s.active) continue;
    let date = scheduledRow(s).nextDate;
    let guard = 0;
    while (date <= horizon && guard++ < 60) {
      if (date >= todayStr) items.push({ date, kind: 'scheduled',
        label: 'Scheduled payment' + (s.external_name ? ' to ' + s.external_name : ''),
        amount: parseFloat(s.amount), accountId: s.from_account_id });
      date = advanceDate(date, s.frequency);
    }
  }
  for (const d of directDebits) {
    if (!d.active) continue;
    const date = nextDirectDebitDate(d, todayStr);
    if (date && date <= horizon) items.push({ date, kind: 'direct_debit',
      label: 'Direct debit: ' + d.name, amount: parseFloat(d.amount),
      accountId: d.from_account_id });
  }
  for (const l of loans) {
    if (l.status !== 'active') continue;
    // One monthly payment assumed inside any 30-day window.
    items.push({ date: addDays(todayStr, Math.min(days, 30)), kind: 'loan_repayment',
      label: 'Loan repayment' + (l.purpose ? ' (' + l.purpose + ')' : ''),
      amount: Math.min(parseFloat(l.monthly_payment), parseFloat(l.outstanding)),
      accountId: l.account_id });
  }
  return items.filter(i => i.amount > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}
async function cashflowForecast(db, days, todayStr) {
  const n = Math.min(90, Math.max(1, Math.floor(parseFloat(days)) || 30));
  const today = todayStr || new Date().toISOString().slice(0, 10);
  const sum = await summary(db);
  const scheduled = (await db.query(
    'SELECT * FROM bank_scheduled WHERE active=TRUE ORDER BY next_date, id')).rows;
  const directDebits = (await db.query(
    'SELECT * FROM bank_direct_debits WHERE active=TRUE ORDER BY day_of_month, id')).rows;
  const loans = (await db.query(
    "SELECT * FROM bank_loans WHERE status='active' ORDER BY id")).rows;
  const items = forecastItems({ scheduled, directDebits, loans }, today, n);
  const totalOut = num(items.reduce((x, i) => x + i.amount, 0));
  return { demo: true, days: n, from: today, to: addDays(today, n),
    currentBalanceGBP: sum.totalBalance, forecastOut: totalOut,
    projectedBalanceGBP: num(sum.totalBalance - totalOut),
    shortfall: sum.totalBalance - totalOut < 0, items,
    note: 'Demo forecast from scheduled payments, direct debits and loan repayments only — no real money.' };
}


/* --- Round-ups, subscription detection, safe-to-spend, split bills (DEMO) --- */
function roundupFor(amount, multiplier) {
  const a = num(amount); if (!(a > 0)) return 0;
  const m = Math.min(5, Math.max(1, Math.floor(parseFloat(multiplier)) || 1));
  const diff = num(Math.ceil(a) - a);
  return num(diff * m);
}
function roundupSettingsRow(r) {
  if (!r) return { enabled: false, sourceAccountId: null, targetAccountId: null, multiplier: 1 };
  return { enabled: !!r.enabled, sourceAccountId: r.source_account_id,
    targetAccountId: r.target_account_id, multiplier: r.multiplier || 1 };
}
async function getRoundups(db) {
  const s = (await db.query('SELECT * FROM bank_roundup_settings WHERE id=1')).rows[0];
  const settings = roundupSettingsRow(s);
  const hist = await db.query('SELECT * FROM bank_roundups ORDER BY id DESC LIMIT 50');
  const total = await db.query('SELECT COALESCE(SUM(amount),0) AS total, COUNT(*)::int AS n FROM bank_roundups');
  let pending = [];
  if (settings.sourceAccountId) {
    const cand = await db.query(
      `SELECT t.* FROM bank_transactions t
       WHERE t.account_id=$1 AND t.type IN ('withdraw','payee','direct_debit')
         AND NOT EXISTS (SELECT 1 FROM bank_roundups r WHERE r.source_tx_id=t.id)
       ORDER BY t.id DESC LIMIT 100`, [settings.sourceAccountId]);
    pending = cand.rows.map(tx => ({ txId: tx.id, amount: parseFloat(tx.amount),
      note: tx.note, counterparty: tx.counterparty, createdAt: tx.created_at,
      roundup: roundupFor(tx.amount, settings.multiplier) })).filter(x => x.roundup > 0);
  }
  return { demo: true, settings,
    pending, pendingTotal: num(pending.reduce((x, i) => x + i.roundup, 0)),
    history: hist.rows.map(r => ({ id: r.id, sourceTxId: r.source_tx_id,
      sourceAccountId: r.source_account_id, targetAccountId: r.target_account_id,
      amount: parseFloat(r.amount), createdAt: r.created_at })),
    totalSaved: num(parseFloat(total.rows[0].total)), count: total.rows[0].n,
    note: 'Demo round-ups: spare change from spending moved to savings. No real money.' };
}
async function setRoundup(db, input) {
  input = input || {};
  const enabled = !!input.enabled;
  const sourceId = validAccountId(input.sourceAccountId);
  const targetId = validAccountId(input.targetAccountId);
  const multiplier = Math.min(5, Math.max(1, Math.floor(parseFloat(input.multiplier)) || 1));
  if (enabled) {
    if (!sourceId || !targetId) throw err('Choose source and target accounts');
    if (sourceId === targetId) throw err('Source and target must be different accounts');
    if (!await getAccount(db, sourceId) || !await getAccount(db, targetId))
      throw err('Account not found');
  }
  const r = await db.query(
    `INSERT INTO bank_roundup_settings(id,enabled,source_account_id,target_account_id,multiplier,updated_at)
     VALUES(1,$1,$2,$3,$4,now())
     ON CONFLICT(id) DO UPDATE SET enabled=$1,source_account_id=$2,target_account_id=$3,multiplier=$4,updated_at=now()
     RETURNING *`, [enabled, sourceId, targetId, multiplier]);
  await notify(db, enabled ? 'Round-ups on (demo): spare change to savings ×' + multiplier
    : 'Round-ups off (demo)');
  return { settings: roundupSettingsRow(r.rows[0]), roundups: await getRoundups(db) };
}
async function applyRoundups(db) {
  return withTransaction(db, async tx => {
    const s = (await tx.query('SELECT * FROM bank_roundup_settings WHERE id=1')).rows[0];
    const settings = roundupSettingsRow(s);
    if (!settings.enabled) throw err('Round-ups are off — turn them on first');
    const cand = await tx.query(
      `SELECT t.* FROM bank_transactions t
       WHERE t.account_id=$1 AND t.type IN ('withdraw','payee','direct_debit')
         AND NOT EXISTS (SELECT 1 FROM bank_roundups r WHERE r.source_tx_id=t.id)
       ORDER BY t.id ASC LIMIT 100 FOR UPDATE OF t`, [settings.sourceAccountId]);
    const items = cand.rows.map(row => ({ row, roundup: roundupFor(row.amount, settings.multiplier) }))
      .filter(x => x.roundup > 0);
    const total = num(items.reduce((x, i) => x + i.roundup, 0));
    if (!items.length || total <= 0)
      return { applied: 0, total: 0, message: 'No new spending to round up (demo)' };
    const locked = await lockAccounts(tx, [settings.sourceAccountId, settings.targetAccountId]);
    const from = locked.get(settings.sourceAccountId), to = locked.get(settings.targetAccountId);
    if (!from || !to) throw err('Account not found');
    if (from.frozen || to.frozen) throw err('One of the accounts is frozen');
    if (parseFloat(from.balance) < total) throw err('Insufficient balance for round-ups');
    // Claim each source tx first (unique) so a concurrent apply cannot double-save.
    for (const i of items)
      await tx.query(
        'INSERT INTO bank_roundups(source_tx_id,source_account_id,target_account_id,amount) VALUES($1,$2,$3,$4)',
        [i.row.id, settings.sourceAccountId, settings.targetAccountId, i.roundup]);
    await applyTx(tx, from, 'transfer_out', total, 'Round-ups (demo) ×' + items.length, to.name, -total, 'Savings');
    await applyTx(tx, to, 'transfer_in', total, 'Round-ups (demo) ×' + items.length, from.name, total, 'Savings');
    await notify(tx, 'Round-ups saved ' + total + ' to ' + to.name + ' (demo)');
    return { applied: items.length, total,
      items: items.map(i => ({ txId: i.row.id, amount: parseFloat(i.row.amount), roundup: i.roundup })) };
  });
}
function detectSubscriptions(rows, todayStr) {
  const today = todayStr || new Date().toISOString().slice(0, 10);
  const groups = {};
  for (const r of rows || []) {
    if (!['withdraw', 'payee', 'direct_debit'].includes(r.type)) continue;
    const label = String(r.counterparty || r.note || '').trim();
    if (!label || /round-up|scheduled payment|opening/i.test(label)) continue;
    const key = label.toLowerCase().replace(/\s+/g, ' ');
    (groups[key] = groups[key] || { label, txs: [] }).txs.push(r);
  }
  const out = [];
  for (const g of Object.values(groups)) {
    if (g.txs.length < 2) continue;
    const sorted = [...g.txs].sort((a, b) =>
      new Date(a.created_at || a.createdAt) - new Date(b.created_at || b.createdAt));
    const amounts = sorted.map(x => parseFloat(x.amount));
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    // Recurring = similar amounts (within 20% of average) at least twice.
    if (!amounts.every(a => Math.abs(a - avg) <= Math.max(1, avg * 0.2))) continue;
    const dates = sorted.map(x => new Date(x.created_at || x.createdAt).getTime()).filter(isFinite);
    const gaps = dates.slice(1).map((d, i) => (d - dates[i]) / 864e5).filter(d => d > 0);
    const avgGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 30;
    const cadence = avgGap <= 10 ? 'weekly' : avgGap <= 45 ? 'monthly' : 'irregular';
    const monthlyCost = cadence === 'weekly' ? avg * 52 / 12 : avg * 30 / Math.max(avgGap, 1);
    const last = dates.length ? new Date(Math.max(...dates)) : null;
    const next = last ? new Date(last.getTime() + avgGap * 864e5) : null;
    out.push({ label: g.label, occurrences: sorted.length, avgAmount: num(avg),
      lastAmount: num(amounts[amounts.length - 1]), cadence,
      avgGapDays: Math.round(avgGap), monthlyCost: num(monthlyCost),
      lastDate: last ? last.toISOString().slice(0, 10) : null,
      nextExpected: next ? next.toISOString().slice(0, 10) : null,
      category: sorted[sorted.length - 1].category || 'Other' });
  }
  out.sort((a, b) => b.monthlyCost - a.monthlyCost);
  return { demo: true, asOf: today, subscriptions: out,
    monthlyTotal: num(out.reduce((s, x) => s + x.monthlyCost, 0)),
    note: 'Detected from repeated similar demo payments — check before cancelling anything real.' };
}
async function getSubscriptions(db) {
  const r = await db.query('SELECT * FROM bank_transactions ORDER BY id DESC LIMIT 500');
  return detectSubscriptions(r.rows);
}
async function safeToSpend(db, todayStr) {
  const today = todayStr || new Date().toISOString().slice(0, 10);
  const sum = await summary(db);
  const forecast = await cashflowForecast(db, 30, today);
  const budgets = await getBudgets(db);
  const budgetRemaining = num(budgets.budgets.reduce(
    (s, b) => s + Math.max(0, b.remaining || 0), 0));
  const goals = (await db.query('SELECT * FROM bank_goals ORDER BY id')).rows.map(g => goalRow(g, today));
  const goalMonthly = num(goals.reduce((s, g) => s + (g.monthlyNeeded || 0), 0));
  const subs = await getSubscriptions(db);
  const reserved = num(forecast.forecastOut + goalMonthly);
  const safe = num(sum.totalBalance - reserved);
  const endOfMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0));
  const daysLeft = Math.max(1, Math.round(
    (endOfMonth - Date.parse(today + 'T00:00:00Z')) / 864e5) + 1);
  return { demo: true, asOf: today, totalBalanceGBP: sum.totalBalance,
    forecastOut30d: forecast.forecastOut, goalMonthlyNeeded: goalMonthly,
    budgetRemainingThisMonth: budgetRemaining,
    subscriptionsMonthly: subs.monthlyTotal, subscriptionCount: subs.subscriptions.length,
    reserved, safeToSpend: safe, daysLeftInMonth: daysLeft,
    safePerDay: num(Math.max(0, safe) / daysLeft),
    shortfall: safe < 0,
    note: 'Demo safe-to-spend = balance − next-30-days known outflows − goal monthly needed. Budgets/subscriptions shown for context (already partly in forecast). No real money.' };
}
function paymentRequestRow(r) {
  const total = parseFloat(r.total), per = parseFloat(r.per_person);
  return { id: r.id, title: r.title, accountId: r.account_id, total,
    people: r.people, perPerson: per, paidCount: r.paid_count,
    collected: num(per * r.paid_count),
    outstanding: num(Math.max(0, total - per * r.paid_count - per)), // others still owe (excl. organiser share)
    status: r.status, createdAt: r.created_at };
}
async function listPaymentRequests(db) {
  const r = await db.query('SELECT * FROM bank_payment_requests ORDER BY id DESC LIMIT 50');
  return { demo: true, requests: r.rows.map(paymentRequestRow) };
}
async function createPaymentRequest(db, input) {
  input = input || {};
  const title = String(input.title || '').trim().slice(0, 120);
  if (!title) throw err('Title is required');
  const total = validAmount(input.total != null ? input.total : input.amount);
  if (!total) throw err('Total must be more than 0');
  const people = Math.floor(parseFloat(input.people));
  if (!(people >= 2 && people <= 50)) throw err('People must be 2–50 (including you)');
  const accountId = validAccountId(input.accountId);
  if (!accountId || !await getAccount(db, accountId)) throw err('Account not found');
  const per = num(total / people);
  const r = await db.query(
    `INSERT INTO bank_payment_requests(title,account_id,total,people,per_person)
     VALUES($1,$2,$3,$4,$5) RETURNING *`, [title, accountId, total, people, per]);
  await notify(db, 'Split bill created: ' + title + ' — ' + per + ' each × ' + people + ' (demo)');
  return { request: paymentRequestRow(r.rows[0]) };
}
async function settlePaymentRequest(db, id) {
  return withTransaction(db, async tx => {
    const r = await tx.query('SELECT * FROM bank_payment_requests WHERE id=$1 FOR UPDATE', [id]);
    const req = r.rows[0]; if (!req) throw err('Payment request not found');
    if (req.status !== 'open') throw err('This split bill is already settled');
    if (req.paid_count >= req.people - 1) throw err('Everyone has already paid');
    const acct = await lockAccount(tx, req.account_id);
    if (!acct) throw err('Account not found');
    if (acct.frozen) throw err('Account is frozen');
    const per = parseFloat(req.per_person);
    await applyTx(tx, acct, 'deposit', per, 'Split bill: ' + req.title, 'Demo friend', per, 'Income');
    const paid = req.paid_count + 1;
    const status = paid >= req.people - 1 ? 'settled' : 'open';
    const upd = await tx.query(
      'UPDATE bank_payment_requests SET paid_count=$1,status=$2 WHERE id=$3 RETURNING *',
      [paid, status, id]);
    await notify(tx, 'Split bill payment received: ' + per + ' for ' + req.title +
      (status === 'settled' ? ' — settled 🎉' : '') + ' (demo)');
    return { request: paymentRequestRow(upd.rows[0]), received: per };
  });
}

// ---- Spending insights, search, statement CSV, alert rules, disputes (DEMO) ----
function spendingInsightsFrom(rows, monthStr) {
  const month = /^\d{4}-\d{2}$/.test(monthStr || '') ? monthStr : new Date().toISOString().slice(0, 7);
  const prevDate = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1));
  const prevMonth = prevDate.toISOString().slice(0, 7);
  const norm = (rows || []).map(r => ({ id: r.id, accountId: r.account_id != null ? r.account_id : r.accountId,
    type: r.type, amount: parseFloat(r.amount) || 0, note: r.note || '', counterparty: r.counterparty || '',
    category: r.category || 'Other',
    createdAt: r.created_at || r.createdAt,
    month: String(r.created_at || r.createdAt || '').slice(0, 7) }));
  const out = norm.filter(r => OUTFLOW.includes(r.type));
  const thisOut = out.filter(r => r.month === month), prevOut = out.filter(r => r.month === prevMonth);
  const catTotals = list => { const o = {}; for (const r of list) o[r.category] = num((o[r.category] || 0) + r.amount); return o; };
  const cur = catTotals(thisOut), prev = catTotals(prevOut);
  const categoryChanges = [...new Set([...Object.keys(cur), ...Object.keys(prev)])].map(category => ({
    category, thisMonth: cur[category] || 0, prevMonth: prev[category] || 0,
    change: num((cur[category] || 0) - (prev[category] || 0)),
    changePct: prev[category] ? num(((cur[category] || 0) - prev[category]) / prev[category] * 100) : null,
    spike: (cur[category] || 0) > 0 && (!prev[category] || (cur[category] - prev[category]) / prev[category] >= 0.5)
  })).sort((a, b) => b.change - a.change);
  const largest = [...thisOut].sort((a, b) => b.amount - a.amount).slice(0, 5)
    .map(r => ({ id: r.id, amount: r.amount, category: r.category, note: r.note, counterparty: r.counterparty, createdAt: r.createdAt }));
  const dupMap = {};
  for (const r of out) {
    const day = String(r.createdAt || '').slice(0, 10);
    const k = [r.accountId, r.amount.toFixed(2), (r.note || r.counterparty || '').toLowerCase(), day].join('|');
    (dupMap[k] = dupMap[k] || []).push(r);
  }
  const possibleDuplicates = Object.values(dupMap).filter(g => g.length > 1)
    .map(g => ({ amount: g[0].amount, note: g[0].note, counterparty: g[0].counterparty,
      date: String(g[0].createdAt || '').slice(0, 10), count: g.length, transactionIds: g.map(r => r.id) }));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, i) => ({
    day, total: num(thisOut.filter(r => new Date(r.createdAt).getUTCDay() === i)
      .reduce((sum, r) => sum + r.amount, 0)) }));
  const totalOut = num(thisOut.reduce((sum, r) => sum + r.amount, 0));
  const totalIn = num(norm.filter(r => r.month === month && INFLOW.includes(r.type))
    .reduce((sum, r) => sum + r.amount, 0));
  const insights = [];
  if (categoryChanges[0] && categoryChanges[0].spike && categoryChanges[0].change > 0)
    insights.push(categoryChanges[0].category + ' spending is up ' + gbpText(categoryChanges[0].change) + ' vs last month (demo).');
  if (possibleDuplicates.length)
    insights.push(possibleDuplicates.length + ' possible duplicate charge group(s) found — check before disputing (demo).');
  if (totalOut > totalIn && totalOut > 0)
    insights.push('Spending exceeded income this month by ' + gbpText(totalOut - totalIn) + ' (demo).');
  if (!insights.length) insights.push('No unusual spending patterns detected this month (demo).');
  return { demo: true, month, prevMonth, totalIn, totalOut, net: num(totalIn - totalOut),
    transactionCount: thisOut.length, categoryChanges, largest, possibleDuplicates, weekday, insights,
    note: 'DEMO insights from fictional transactions. Possible duplicates are same account/amount/note/day — verify, not proof of error.' };
}
function gbpText(n) { return '£' + num(n).toFixed(2); }
async function getSpendingInsights(db, month) {
  const r = await db.query('SELECT * FROM bank_transactions ORDER BY id DESC LIMIT 1000');
  return spendingInsightsFrom(r.rows, month);
}
async function searchTransactions(db, input) {
  input = input || {};
  const q = String(input.q || input.query || '').trim().slice(0, 120);
  const limit = Math.min(200, Math.max(1, parseInt(input.limit, 10) || 50));
  const clauses = [], params = [];
  if (q) { params.push('%' + q.replace(/[%_\\]/g, '\\$&') + '%');
    clauses.push("(note ILIKE $" + params.length + " ESCAPE '\\' OR counterparty ILIKE $" + params.length +
      " ESCAPE '\\' OR category ILIKE $" + params.length + " ESCAPE '\\' OR type ILIKE $" + params.length + " ESCAPE '\\')"); }
  if (input.accountId != null && input.accountId !== '') {
    const aid = validAccountId(input.accountId); if (!aid) throw err('account_id must be a positive number');
    params.push(aid); clauses.push('account_id=$' + params.length); }
  if (input.category) { if (!CATEGORIES.includes(input.category)) throw err('Unknown category');
    params.push(input.category); clauses.push('category=$' + params.length); }
  if (input.type) { params.push(String(input.type).slice(0, 40)); clauses.push('type=$' + params.length); }
  if (input.minAmount != null && input.minAmount !== '') { const v = Number(input.minAmount);
    if (!isFinite(v) || v < 0) throw err('min_amount must be 0 or more');
    params.push(v); clauses.push('amount>=$' + params.length); }
  if (input.maxAmount != null && input.maxAmount !== '') { const v = Number(input.maxAmount);
    if (!isFinite(v) || v < 0) throw err('max_amount must be 0 or more');
    params.push(v); clauses.push('amount<=$' + params.length); }
  params.push(limit);
  const sql = 'SELECT * FROM bank_transactions' + (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '') +
    ' ORDER BY id DESC LIMIT $' + params.length;
  const r = await db.query(sql, params);
  const transactions = r.rows.map(txRow);
  return { demo: true, query: q, count: transactions.length, transactions,
    totalIn: num(transactions.filter(t => INFLOW.includes(t.type)).reduce((s, t) => s + t.amount, 0)),
    totalOut: num(transactions.filter(t => OUTFLOW.includes(t.type)).reduce((s, t) => s + t.amount, 0)) };
}
function csvCellBank(v) { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
async function getStatementCsv(db, input) {
  input = input || {};
  const month = /^\d{4}-\d{2}$/.test(input.month || '') ? input.month : new Date().toISOString().slice(0, 7);
  const params = [month]; let where = "to_char(created_at,'YYYY-MM')=$1";
  if (input.accountId != null && input.accountId !== '') {
    const aid = validAccountId(input.accountId); if (!aid) throw err('account_id must be a positive number');
    params.push(aid); where += ' AND account_id=$2'; }
  const r = await db.query('SELECT * FROM bank_transactions WHERE ' + where + ' ORDER BY created_at, id LIMIT 1000', params);
  const rows = r.rows.map(txRow);
  const header = 'id,date,account_id,type,category,note,counterparty,amount_gbp,balance_after';
  const csv = [header].concat(rows.map(t => [t.id, t.createdAt, t.accountId, t.type, t.category,
    t.note, t.counterparty, t.amount, t.balanceAfter == null ? '' : t.balanceAfter].map(csvCellBank).join(','))).join('\n');
  return { demo: true, month, rows: rows.length, filename: 'linn-bank-statement-' + month + '-demo.csv', csv,
    totalIn: num(rows.filter(t => INFLOW.includes(t.type)).reduce((s, t) => s + t.amount, 0)),
    totalOut: num(rows.filter(t => OUTFLOW.includes(t.type)).reduce((s, t) => s + t.amount, 0)),
    note: 'DEMO statement CSV — fictional transactions, no real money.' };
}
function alertRuleRow(r, accounts) {
  const threshold = parseFloat(r.threshold);
  const scoped = r.account_id ? (accounts || []).filter(a => a.id === r.account_id) : (accounts || []);
  const balanceGBP = num(scoped.reduce((s, a) => s + (a.balanceGBP != null ? a.balanceGBP : parseFloat(a.balance) || 0), 0));
  return { id: r.id, accountId: r.account_id, threshold, enabled: r.enabled !== false,
    balanceGBP, triggered: r.enabled !== false && balanceGBP < threshold, createdAt: r.created_at };
}
async function getAlertRules(db) {
  const sum = await summary(db);
  const r = await db.query('SELECT * FROM bank_alert_rules ORDER BY id DESC LIMIT 50');
  const rules = r.rows.map(x => alertRuleRow(x, sum.accounts));
  return { demo: true, rules, triggered: rules.filter(x => x.triggered).length,
    note: 'DEMO low-balance alert rules evaluated against fictional balances (GBP-converted at demo rates). No real alerts are sent.' };
}
async function setAlertRule(db, input) {
  input = input || {};
  const threshold = num(input.threshold);
  if (!isFinite(threshold) || threshold < 0 || threshold > 10000000) throw err('Threshold must be 0 or more');
  let accountId = null;
  if (input.accountId != null && input.accountId !== '') {
    accountId = validAccountId(input.accountId);
    if (!accountId || !await getAccount(db, accountId)) throw err('Account not found');
  }
  const enabled = input.enabled === undefined ? true : !!input.enabled;
  const r = await db.query(
    'INSERT INTO bank_alert_rules(account_id,threshold,enabled) VALUES($1,$2,$3) RETURNING *',
    [accountId, threshold, enabled]);
  await notify(db, 'Low-balance alert rule set: below £' + threshold + (accountId ? ' (one account)' : ' (all accounts)') + ' (demo)');
  const all = await getAlertRules(db);
  return { rule: all.rules.find(x => x.id === r.rows[0].id), ...all };
}
async function deleteAlertRule(db, id) {
  const rid = validAccountId(id); if (!rid) throw err('id must be a positive number');
  const r = await db.query('DELETE FROM bank_alert_rules WHERE id=$1 RETURNING id', [rid]);
  if (!r.rows[0]) throw err('Alert rule not found');
  return { deleted: rid, ...(await getAlertRules(db)) };
}
function disputeRow(r) {
  return { id: r.id, transactionId: r.transaction_id, reason: r.reason, status: r.status,
    note: r.note, createdAt: r.created_at, updatedAt: r.updated_at,
    transaction: r.tx_amount != null ? { amount: parseFloat(r.tx_amount), type: r.tx_type,
      note: r.tx_note, category: r.tx_category, accountId: r.tx_account_id, createdAt: r.tx_created_at } : null };
}
async function listDisputes(db) {
  const r = await db.query(
    `SELECT d.*, t.amount AS tx_amount, t.type AS tx_type, t.note AS tx_note,
            t.category AS tx_category, t.account_id AS tx_account_id, t.created_at AS tx_created_at
     FROM bank_disputes d JOIN bank_transactions t ON t.id=d.transaction_id
     ORDER BY d.id DESC LIMIT 100`);
  const disputes = r.rows.map(disputeRow);
  return { demo: true, disputes, open: disputes.filter(d => d.status === 'open' || d.status === 'investigating').length,
    note: 'DEMO disputes — fictional transactions; raising one moves no real money and contacts no real bank.' };
}
async function createDispute(db, input) {
  input = input || {};
  const txId = validAccountId(input.transactionId != null ? input.transactionId : input.transaction_id);
  if (!txId) throw err('transaction_id must be a positive number');
  const reason = String(input.reason || '').trim().slice(0, 300);
  if (!reason) throw err('Reason is required');
  const tx = await db.query('SELECT * FROM bank_transactions WHERE id=$1', [txId]);
  if (!tx.rows[0]) throw err('Transaction not found');
  const dup = await db.query(
    "SELECT id FROM bank_disputes WHERE transaction_id=$1 AND status IN ('open','investigating')", [txId]);
  if (dup.rows[0]) throw err('An open dispute already exists for this transaction');
  const r = await db.query(
    'INSERT INTO bank_disputes(transaction_id,reason) VALUES($1,$2) RETURNING *', [txId, reason]);
  await notify(db, 'Dispute raised for transaction #' + txId + ' (demo)');
  const all = await listDisputes(db);
  return { dispute: all.disputes.find(d => d.id === r.rows[0].id), ...all };
}
async function updateDispute(db, input) {
  input = input || {};
  const id = validAccountId(input.id); if (!id) throw err('id must be a positive number');
  const status = String(input.status || '').toLowerCase();
  if (!['open', 'investigating', 'resolved', 'rejected'].includes(status))
    throw err('status must be open, investigating, resolved or rejected');
  const note = String(input.note || '').slice(0, 300);
  const r = await db.query(
    'UPDATE bank_disputes SET status=$1, note=$2, updated_at=now() WHERE id=$3 RETURNING *',
    [status, note, id]);
  if (!r.rows[0]) throw err('Dispute not found');
  await notify(db, 'Dispute #' + id + ' marked ' + status + ' (demo)');
  const all = await listDisputes(db);
  return { dispute: all.disputes.find(d => d.id === id), ...all };
}


// ---- Audit 4: net-worth trend / goal forecast / loan overpayment sim (DEMO) ----
function netWorthTrendFrom(txRows, accounts, months) {
  const n = Math.min(24, Math.max(2, Math.floor(months) || 6));
  const now = new Date(); const keys = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  const rateOf = {}; (accounts || []).forEach(a => { rateOf[a.id] = RATES[a.currency] || 1; });
  // Rebuild GBP balance at each month end from signed transaction amounts.
  const signed = (txRows || []).map(t => {
    const amt = Math.abs(parseFloat(t.amount) || 0) * (rateOf[t.account_id] || 1);
    const when = t.created_at instanceof Date ? t.created_at.toISOString() : String(t.created_at || '');
    return { month: when.slice(0, 7), delta: INFLOW.includes(t.type) ? amt : -amt };
  }).filter(t => /^\d{4}-\d{2}$/.test(t.month));
  let running = signed.filter(t => t.month < keys[0]).reduce((s, t) => s + t.delta, 0);
  const series = keys.map(month => {
    const inMonth = signed.filter(t => t.month === month);
    const net = inMonth.reduce((s, t) => s + t.delta, 0);
    running += net;
    return { month, netChangeGBP: num(net), balanceGBP: num(running), transactions: inMonth.length };
  });
  const first = series[0].balanceGBP, last = series[series.length - 1].balanceGBP;
  return { demo: true, months: n, series, changeGBP: num(last - first),
    changePct: first ? num((last - first) / Math.abs(first) * 100) : null,
    note: 'DEMO net-worth trend rebuilt from demo transactions (GBP-converted). No real money.' };
}
async function getNetWorthTrend(db, months) {
  const tx = await db.query('SELECT account_id,type,amount,created_at FROM bank_transactions ORDER BY created_at, id');
  const accts = await db.query('SELECT id,currency FROM bank_accounts');
  return netWorthTrendFrom(tx.rows, accts.rows, months);
}
function goalForecastFrom(goals, monthlyContribution) {
  const extra = Math.max(0, num(monthlyContribution) || 0);
  const today = new Date();
  const rows = (goals || []).map(g => {
    const base = goalRow(g);
    const remaining = Math.max(0, num(base.target - base.saved));
    const pace = extra > 0 ? extra : (base.monthlyNeeded || 0);
    const monthsToGoal = remaining === 0 ? 0 : (pace > 0 ? Math.ceil(remaining / pace) : null);
    let projectedDate = null;
    if (monthsToGoal != null) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + monthsToGoal, 1));
      projectedDate = d.toISOString().slice(0, 10);
    }
    return { ...base, remaining, assumedMonthly: pace, monthsToGoal, projectedDate,
      onTrack: base.deadline && projectedDate ? projectedDate <= base.deadline : null };
  });
  return { demo: true, monthlyContribution: extra || null, goals: rows,
    totalRemaining: num(rows.reduce((s, r) => s + r.remaining, 0)),
    note: 'DEMO goal forecast: months at the assumed monthly saving (your figure, else the amount needed by each deadline).' };
}
async function getGoalForecast(db, monthlyContribution) {
  const r = await db.query('SELECT * FROM bank_goals ORDER BY id');
  return goalForecastFrom(r.rows, monthlyContribution);
}
function simulateLoanOverpayment(input) {
  input = input || {};
  const outstanding = num(input.outstanding), apr = num(input.apr);
  const monthly = num(input.monthlyPayment), extra = Math.max(0, num(input.extraMonthly) || 0);
  if (!(outstanding > 0)) throw err('outstanding must be more than 0');
  if (!(monthly > 0)) throw err('monthlyPayment must be more than 0');
  if (apr < 0 || apr > 100) throw err('apr must be 0-100');
  const run = pay => {
    let bal = outstanding, months = 0, interest = 0;
    while (bal > 0.005 && months < 600) {
      const i = bal * apr / 100 / 12; interest += i; bal += i;
      const p = Math.min(pay, bal); bal -= p; months++;
      if (p <= i && bal > 0.005) return { months: null, totalInterest: null, neverPaysOff: true };
    }
    return { months, totalInterest: num(interest), totalPaid: num(outstanding + interest) };
  };
  const baseline = run(monthly), withExtra = run(monthly + extra);
  return { demo: true, outstanding, apr, monthlyPayment: monthly, extraMonthly: extra,
    baseline, withExtra,
    monthsSaved: baseline.months != null && withExtra.months != null
      ? baseline.months - withExtra.months : null,
    interestSaved: baseline.totalInterest != null && withExtra.totalInterest != null
      ? num(baseline.totalInterest - withExtra.totalInterest) : null,
    note: 'DEMO overpayment simulation only — no payment is made and no real loan changes.' };
}
async function simulateLoanOverpaymentFor(db, input) {
  input = input || {};
  if (input.loan_id != null || input.loanId != null) {
    const id = Math.floor(parseFloat(input.loan_id != null ? input.loan_id : input.loanId));
    const r = await db.query('SELECT * FROM bank_loans WHERE id=$1', [id]);
    if (!r.rows[0]) throw err('Loan not found');
    const loan = loanRow(r.rows[0]);
    return { loan, ...simulateLoanOverpayment({ outstanding: loan.outstanding, apr: loan.apr,
      monthlyPayment: loan.monthlyPayment, extraMonthly: input.extraMonthly }) };
  }
  return simulateLoanOverpayment(input);
}

module.exports = { getPool, passwordMatches, ensure, validAmount, num, getAccount,
  withTransaction, withSavepoint, lockAccount, lockAccounts,
  deposit, withdraw, transfer, acctRow, txRow, summary, err, notify, analytics,
  addToGoal, runDuePayments, applyInterest, goalRow, scheduledRow, cardRow,
  cleanCategory, cleanCurrency, RATES, CATEGORIES, advanceDate,
  payeeRow, payPayee, directDebitRow, ddDue, runDirectDebits,
  creditScore, computeScoreFromStats, scoreBand,
  loanRow, loanDecision, applyLoan, repayLoan,
  getRewards, redeemRewards, earnPoints, pointsForAmount, rewardsBalance,
  cardDetails, genCardNumber, formatCardNumber, genSortCode,
  integrationsStatus, stripSecrets, transactionEmailContent,
  sendNotificationEmail, notifyByEmail, emailQueueStats,
  budgetRow, getBudgets, setBudget, deleteBudget,
  addDays, nextDirectDebitDate, forecastItems, cashflowForecast,
  roundupFor, getRoundups, setRoundup, applyRoundups,
  detectSubscriptions, getSubscriptions, safeToSpend,
  paymentRequestRow, listPaymentRequests, createPaymentRequest, settlePaymentRequest,
  spendingInsightsFrom, getSpendingInsights, searchTransactions, getStatementCsv,
  alertRuleRow, getAlertRules, setAlertRule, deleteAlertRule,
  disputeRow, listDisputes, createDispute, updateDispute,
  netWorthTrendFrom, getNetWorthTrend, goalForecastFrom, getGoalForecast,
  simulateLoanOverpayment, simulateLoanOverpaymentFor };
