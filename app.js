'use strict';
const $ = id => document.getElementById(id);
let state = { accounts: [], transactions: [], cards: [], goals: [], scheduled: [], notifications: [], analytics: null, payees: [], directDebits: [], loans: [], creditScore: null, rewards: null, integrations: null, emailQueue: null };
const gbp = n => '£' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SYMBOLS = { GBP: '£', USD: '$', EUR: '€' };
const RATES = { GBP: 1, USD: 0.79, EUR: 0.85 };
const money = (n, cur) => (SYMBOLS[cur] || '£') + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const INFLOW = ['deposit', 'transfer_in', 'interest', 'reward', 'loan'];
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; setTimeout(() => t.hidden = true, 2600); }
function pw() { return sessionStorage.getItem('bankPw') || ''; }
async function api(method, payload) {
  const r = await fetch('/api/bank', { method,
    headers: { 'Content-Type': 'application/json', 'x-admin-password': pw() },
    body: payload ? JSON.stringify(payload) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Request failed');
  return d;
}
function el(tag, text, cls) { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; }
function accountName(id) { const a = state.accounts.find(x => x.id === id); return a ? a.name : 'Account ' + id; }

async function load() {
  state = await api('GET');
  $('totalBalance').textContent = gbp(state.totalBalance);
  $('accountsCount').textContent = state.accountsCount;
  $('monthIn').textContent = gbp(state.monthIn);
  $('monthOut').textContent = gbp(state.monthOut);
  renderAccounts(); renderCards(); renderTx(); fillSelects();
  renderGoals(); renderScheduled(); renderNotifications(); renderAnalytics();
  renderPayees(); renderDirectDebits(); renderLoans(); renderCreditScore(); renderRewards();
  renderBudgets(); renderCashflow(); renderSafeAndSubs(); renderRoundups(); renderPaymentRequests();
  renderInsights(); renderAlertRules(); renderDisputes(); renderNetWorthAndGoals();
  renderIntegrations();
}
function renderIntegrations() {
  const i = state.integrations || {};
  const q = state.emailQueue || {};
  const queued = q.queued ?? i.emailQueueQueued ?? 0;
  const sent = q.sent ?? i.emailQueueSent ?? 0;
  $('emailStatus').textContent = i.emailConfigured
    ? 'Resend email: configured ✓ — deposit, withdrawal, transfer and payee payment notifications are emailed.'
    : 'Resend email: not configured — notifications are queued (set RESEND_API_KEY + EMAIL_FROM + NOTIFY_EMAIL to send).';
  $('emailQueueStatus').textContent =
    'Email queue: ' + queued + ' queued · ' + sent + ' sent.';
  $('stripeStatus').textContent =
    'Stripe: not applicable — demo bank, no real money.';
}
function fillSelects() {
  for (const id of ['fromAccount', 'toAccount', 'cardAccount', 'goalAccount', 'schedFrom', 'payeeFrom', 'ddFrom', 'loanAccount', 'redeemAccount', 'roundupSource', 'roundupTarget', 'splitAccount']) {
    const s = $(id), keep = s.value; s.textContent = '';
    for (const a of state.accounts) { const o = el('option', a.name + ' (' + money(a.balance, a.currency) + ')'); o.value = a.id; s.appendChild(o); }
    if (keep) s.value = keep;
  }
  const st = $('schedTo'), keepSt = st.value; st.textContent = '';
  const ext = el('option', 'External payee…'); ext.value = ''; st.appendChild(ext);
  for (const a of state.accounts) { const o = el('option', a.name); o.value = a.id; st.appendChild(o); }
  st.value = keepSt;
  const ar = $('alertRuleAccount'), keepAr = ar.value; ar.textContent = '';
  const allAr = el('option', 'All accounts · အားလုံး'); allAr.value = ''; ar.appendChild(allAr);
  for (const a of state.accounts) { const o = el('option', a.name); o.value = a.id; ar.appendChild(o); }
  ar.value = keepAr;
  const dt = $('disputeTx'), keepDt = dt.value; dt.textContent = '';
  for (const tx of (state.transactions || []).slice(0, 50)) {
    const o = el('option', '#' + tx.id + ' · ' + tx.type + ' ' + gbp(tx.amount) +
      (tx.note ? ' · ' + tx.note : '')); o.value = tx.id; dt.appendChild(o);
  }
  if (keepDt) dt.value = keepDt;
  const t = $('txAccount'), keep = t.value; t.textContent = '';
  const all = el('option', 'All accounts'); all.value = ''; t.appendChild(all);
  for (const a of state.accounts) { const o = el('option', a.name); o.value = a.id; t.appendChild(o); }
  t.value = keep;
}
function renderAccounts() {
  const box = $('accountsList'); box.textContent = '';
  if (!state.accounts.length) { box.appendChild(el('p', 'No accounts yet — open one below or load demo data.', 'muted')); return; }
  const max = Math.max(...state.accounts.map(a => a.balanceGBP ?? a.balance), 1);
  for (const a of state.accounts) {
    const d = el('div', '', 'account');
    const top = el('div', '', 'row between');
    top.appendChild(el('strong', a.name + (a.frozen ? ' ❄ frozen' : '')));
    top.appendChild(el('span', money(a.balance, a.currency), 'bal'));
    d.appendChild(top);
    d.appendChild(el('div', a.type + ' · ' + (a.currency || 'GBP') +
      ' · Sort code ' + (a.sortCode || '—') + ' · Account ' + a.accountNumber +
      (a.currency && a.currency !== 'GBP' ? ' · ≈ ' + gbp(a.balanceGBP) : '') +
      (a.type === 'savings' ? ' · projected interest ' + money(a.projectedYearlyInterest || 0, a.currency) + '/yr at 4%' : ''), 'muted'));
    const bar = el('div', '', 'bar'), fill = el('i'); fill.style.width = Math.max(2, (a.balanceGBP ?? a.balance) / max * 100) + '%';
    bar.appendChild(fill); d.appendChild(bar);
    const row = el('div', '', 'row');
    const freeze = el('button', a.frozen ? 'Unfreeze' : 'Freeze', 'ghost small');
    freeze.onclick = async () => { await api('POST', { action: 'toggle_freeze', id: a.id }); load(); };
    const del = el('button', 'Delete', 'ghost small');
    del.onclick = async () => {
      if (!confirm('Delete account "' + a.name + '"? Balance must be 0.')) return;
      try { await api('POST', { action: 'delete_account', id: a.id }); toast('Account deleted'); load(); }
      catch (e) { toast(e.message); }
    };
    const copySort = el('button', 'Copy sort code', 'ghost small');
    copySort.onclick = () => copyText(a.sortCode || '', 'Sort code');
    const copyAcct = el('button', 'Copy account no.', 'ghost small');
    copyAcct.onclick = () => copyText(a.accountNumber || '', 'Account number');
    row.append(freeze, del, copySort, copyAcct); d.appendChild(row);
    box.appendChild(d);
  }
}
function renderCards() {
  const box = $('cardsList'); box.textContent = '';
  if (!state.cards.length) box.appendChild(el('p', 'No virtual cards yet.', 'muted'));
  for (const c of state.cards) {
    const d = el('div', '', 'vcard');
    d.appendChild(el('div', 'Linn Bank · DEMO' + (c.frozen ? ' · FROZEN' : '')));
    d.appendChild(el('div', c.masked, 'num'));
    d.appendChild(el('div', accountName(c.accountId) + ' · Expires ' + c.expiry));
    const b = el('button', c.frozen ? 'Unfreeze card' : 'Freeze card', 'ghost small');
    b.onclick = async () => { await api('POST', { action: 'toggle_card', id: c.id }); load(); };
    const viewBtn = el('button', 'View details', 'ghost small');
    viewBtn.onclick = () => showCardDetails(c.id);
    const btnRow = el('div', '', 'row'); btnRow.append(viewBtn, b);
    d.appendChild(btnRow);
    const controls = el('div', '', 'card-controls');
    for (const [key, label] of [['onlinePayments', 'Online payments'], ['atm', 'ATM'], ['contactless', 'Contactless']]) {
      const row = el('label', '', 'toggle-row');
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = c[key] !== false;
      cb.onchange = async () => {
        const payload = { action: 'update_card_controls', id: c.id }; payload[key] = cb.checked;
        try { await api('POST', payload); toast(label + (cb.checked ? ' on' : ' off')); load(); }
        catch (e) { toast(e.message); load(); }
      };
      row.append(cb, el('span', label)); controls.appendChild(row);
    }
    const limitRow = el('div', '', 'row');
    const limitInput = document.createElement('input');
    limitInput.type = 'number'; limitInput.min = '0'; limitInput.step = '1';
    limitInput.value = c.monthlyLimit ?? 1000; limitInput.className = 'limit-input';
    limitInput.setAttribute('aria-label', 'Monthly limit');
    const limitBtn = el('button', 'Set monthly limit', 'ghost small');
    limitBtn.onclick = async () => {
      try { await api('POST', { action: 'update_card_controls', id: c.id, monthlyLimit: limitInput.value });
        toast('Monthly limit set'); load(); } catch (e) { toast(e.message); }
    };
    limitRow.append(el('span', 'Monthly limit'), limitInput, limitBtn);
    controls.appendChild(limitRow);
    d.appendChild(controls); box.appendChild(d);
  }
}
function renderTx() {
  const q = $('txSearch').value.toLowerCase(), type = $('txFilter').value, acct = $('txAccount').value;
  const list = state.transactions.filter(t =>
    (!type || t.type === type) && (!acct || String(t.accountId) === acct) &&
    (!q || (t.note + ' ' + t.counterparty + ' ' + accountName(t.accountId)).toLowerCase().includes(q)));
  const inflow = list.filter(t => INFLOW.includes(t.type)).reduce((s, t) => s + t.amount, 0);
  const outflow = list.filter(t => !INFLOW.includes(t.type)).reduce((s, t) => s + t.amount, 0);
  $('statementLine').textContent = 'Showing ' + list.length + ' transactions · In ' + gbp(inflow) + ' · Out ' + gbp(outflow);
  const box = $('txList'); box.textContent = '';
  if (!list.length) box.appendChild(el('p', 'No transactions.', 'muted'));
  const icons = { deposit: '↓', withdraw: '↑', transfer_in: '⇄', transfer_out: '⇄', interest: '%', goal: '◎', payee: '👤', direct_debit: '↻', loan: '£', loan_repayment: '↩', reward: '★' };
  for (const t of list.slice(0, 100)) {
    const d = el('div', '', 'tx');
    const inflowTx = INFLOW.includes(t.type);
    d.appendChild(el('span', icons[t.type] || '•', 'tx-icon ' + (inflowTx ? 'in' : 'out')));
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', t.type.replace('_', ' ') + ' · ' + accountName(t.accountId) +
      (t.category ? ' · ' + t.category : '') +
      (t.counterparty ? ' · ' + t.counterparty : '') + (t.note ? ' · ' + t.note : '')));
    left.appendChild(el('div', new Date(t.createdAt).toLocaleString('en-GB'), 'muted'));
    const sign = INFLOW.includes(t.type) ? '+' : '−';
    d.append(left, el('strong', sign + gbp(t.amount), sign === '+' ? 'green' : 'red'));
    box.appendChild(d);
  }
}
$('moveKind').onchange = () => { $('toAccount').hidden = $('moveKind').value !== 'transfer'; };
$('loginBtn').onclick = async () => {
  sessionStorage.setItem('bankPw', $('passwordInput').value);
  try { await load(); $('loginView').hidden = true; $('appView').hidden = false; $('logoutBtn').hidden = false; $('bellBtn').hidden = false; }
  catch (e) { $('loginError').textContent = 'Wrong password.'; sessionStorage.removeItem('bankPw'); }
};
$('logoutBtn').onclick = () => { sessionStorage.removeItem('bankPw'); location.reload(); };
$('createAccountBtn').onclick = async () => {
  try {
    await api('POST', { action: 'create_account', name: $('newName').value,
      type: $('newType').value, currency: $('newCurrency').value, openingBalance: $('newOpening').value });
    $('newName').value = ''; $('newOpening').value = ''; toast('Account opened'); load();
  } catch (e) { toast(e.message); }
};
$('seedBtn').onclick = async () => {
  const d = await api('POST', { action: 'seed' });
  toast(d.seeded ? 'Demo data loaded' : 'Accounts already exist'); load();
};
$('moveBtn').onclick = async () => {
  $('moveError').textContent = '';
  const kind = $('moveKind').value, amount = $('moveAmount').value, note = $('moveNote').value, category = $('moveCategory').value;
  try {
    if (kind === 'transfer')
      await api('POST', { action: 'transfer', fromId: $('fromAccount').value, toId: $('toAccount').value, amount, note, category });
    else
      await api('POST', { action: kind, accountId: $('fromAccount').value, amount, note, category });
    $('moveAmount').value = ''; $('moveNote').value = ''; toast('Done'); load();
  } catch (e) { $('moveError').textContent = e.message; }
};
$('issueCardBtn').onclick = async () => {
  try { await api('POST', { action: 'issue_card', accountId: $('cardAccount').value }); toast('Card issued (demo)'); load(); }
  catch (e) { toast(e.message); }
};
$('loanBtn').onclick = () => {
  const P = parseFloat($('loanAmount').value), annual = parseFloat($('loanRate').value),
    years = parseFloat($('loanYears').value);
  if (!(P > 0) || !(annual >= 0) || !(years > 0)) { $('loanResult').textContent = 'Enter valid numbers.'; return; }
  const r = annual / 100 / 12, n = Math.round(years * 12);
  const monthly = r === 0 ? P / n : P * r / (1 - Math.pow(1 + r, -n));
  $('loanResult').textContent = 'Monthly payment ' + gbp(monthly) + ' · Total repaid ' +
    gbp(monthly * n) + ' · Total interest ' + gbp(monthly * n - P);
};
for (const id of ['txSearch', 'txFilter', 'txAccount']) $(id).addEventListener('input', renderTx);

/* Zable-style shell: greeting, bottom-nav tabs, quick actions */
(function () {
  const h = new Date().getHours();
  $('greeting').textContent = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
})();
function showTab(name) {
  for (const p of document.querySelectorAll('.tab-panel')) p.hidden = p.id !== 'panel-' + name;
  for (const b of document.querySelectorAll('.nav-btn')) b.classList.toggle('active', b.dataset.tab === name);
  window.scrollTo(0, 0);
}
for (const b of document.querySelectorAll('.nav-btn')) b.onclick = () => showTab(b.dataset.tab);
function quickMove(kind) {
  $('moveKind').value = kind;
  $('moveKind').onchange();
  showTab('payments');
}
$('qaDeposit').onclick = () => quickMove('deposit');
$('qaWithdraw').onclick = () => quickMove('withdraw');
$('qaTransfer').onclick = () => quickMove('transfer');
$('qaCards').onclick = () => showTab('cards');


/* --- Goals, scheduled, notifications, analytics, interest, converter, export --- */
function renderGoals() {
  const box = $('goalsList'); box.textContent = '';
  if (!state.goals.length) box.appendChild(el('p', 'No savings goals yet.', 'muted'));
  for (const g of state.goals) {
    const d = el('div', '', 'account');
    const top = el('div', '', 'row between');
    top.appendChild(el('strong', g.name + (g.reached ? ' 🎉 reached' : '')));
    top.appendChild(el('span', gbp(g.saved) + ' / ' + gbp(g.target), 'bal'));
    d.appendChild(top);
    d.appendChild(el('div', g.percent + '% · from ' + accountName(g.accountId) +
      (g.deadline ? ' · deadline ' + g.deadline +
        (g.daysLeft < 0 ? ' (overdue)' : ' (' + g.daysLeft + ' days left)') +
        (g.monthlyNeeded ? ' · save ' + gbp(g.monthlyNeeded) + '/month · လစဉ် စုရန်' : '') : ''), 'muted'));
    const bar = el('div', '', 'bar'), fill = el('i'); fill.style.width = Math.max(2, g.percent) + '%';
    bar.appendChild(fill); d.appendChild(bar);
    const row = el('div', '', 'row');
    const amt = document.createElement('input');
    amt.type = 'number'; amt.min = '0'; amt.step = '0.01'; amt.placeholder = 'Add amount';
    amt.className = 'limit-input';
    const add = el('button', 'Add money', 'ghost small');
    add.onclick = async () => {
      try { await api('POST', { action: 'add_to_goal', goalId: g.id, amount: amt.value });
        toast('Added to goal'); load(); } catch (e) { toast(e.message); }
    };
    const del = el('button', 'Delete', 'ghost small');
    del.onclick = async () => {
      if (!confirm('Delete goal "' + g.name + '"?')) return;
      await api('POST', { action: 'delete_goal', id: g.id }); toast('Goal deleted'); load();
    };
    row.append(amt, add, del); d.appendChild(row); box.appendChild(d);
  }
}
function renderScheduled() {
  const box = $('scheduledList'); box.textContent = '';
  const list = state.scheduled || [];
  if (!list.length) box.appendChild(el('p', 'No scheduled payments.', 'muted'));
  for (const s of list) {
    const d = el('div', '', 'tx');
    d.appendChild(el('span', '◷', 'tx-icon'));
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', accountName(s.fromAccountId) + ' → ' +
      (s.toAccountId ? accountName(s.toAccountId) : s.externalName) +
      ' · ' + s.frequency + (s.active ? '' : ' · paused · ရပ်ထားသည်')));
    left.appendChild(el('div', 'Next: ' + s.nextDate, 'muted'));
    d.append(left, el('strong', gbp(s.amount)));
    const toggle = el('button', s.active ? 'Pause · ရပ်ရန်' : 'Resume · ပြန်စရန်', 'ghost small');
    toggle.onclick = async () => {
      await api('POST', { action: 'toggle_scheduled', id: s.id });
      toast(s.active ? 'Scheduled payment paused' : 'Scheduled payment resumed'); load();
    };
    d.appendChild(toggle);
    box.appendChild(d);
  }
}
function renderNotifications() {
  const unread = state.unreadNotifications || 0;
  const badge = $('bellBadge');
  badge.hidden = unread === 0; badge.textContent = unread;
  const box = $('notificationsList'); box.textContent = '';
  if (!state.notifications.length) box.appendChild(el('p', 'No notifications.', 'muted'));
  for (const n of state.notifications) {
    const d = el('div', '', 'tx' + (n.isRead ? '' : ' unread'));
    d.appendChild(el('span', '🔔', 'tx-icon'));
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', n.message));
    left.appendChild(el('div', new Date(n.createdAt).toLocaleString('en-GB'), 'muted'));
    d.appendChild(left); box.appendChild(d);
  }
}
function chartBars(box, rows) {
  box.textContent = '';
  if (!rows.length) { box.appendChild(el('p', 'No data yet.', 'muted')); return; }
  const max = Math.max(...rows.map(r => r.value), 1);
  for (const r of rows) {
    const row = el('div', '', 'chart-row');
    row.appendChild(el('span', r.label, 'chart-label'));
    const bar = el('div', '', 'bar chart-bar'), fill = el('i');
    fill.style.width = Math.max(2, r.value / max * 100) + '%';
    if (r.cls) fill.className = r.cls;
    bar.appendChild(fill); row.appendChild(bar);
    row.appendChild(el('strong', r.text, 'chart-value'));
    box.appendChild(row);
  }
}
function renderAnalytics() {
  const a = state.analytics;
  if (!a) return;
  chartBars($('categoryChart'), a.categoryOutflows.map(c =>
    ({ label: c.category, value: c.total, text: gbp(c.total) })));
  const rows = [];
  for (const m of a.last6Months) {
    rows.push({ label: m.month + ' in', value: m.in, text: gbp(m.in), cls: 'fill-in' });
    rows.push({ label: m.month + ' out', value: m.out, text: gbp(m.out), cls: 'fill-out' });
  }
  chartBars($('monthsChart'), rows);
}
$('bellBtn').onclick = () => {
  showTab('home');
  $('notificationsCard').hidden = !$('notificationsCard').hidden;
};
$('markReadBtn').onclick = async () => {
  await api('POST', { action: 'mark_notifications_read' }); load();
};
$('createGoalBtn').onclick = async () => {
  try {
    await api('POST', { action: 'create_goal', name: $('goalName').value,
      target: $('goalTarget').value, accountId: $('goalAccount').value,
      deadline: $('goalDeadline').value || null });
    $('goalName').value = ''; $('goalTarget').value = ''; $('goalDeadline').value = '';
    toast('Goal created'); load();
  } catch (e) { toast(e.message); }
};
$('createScheduledBtn').onclick = async () => {
  $('schedError').textContent = '';
  try {
    await api('POST', { action: 'create_scheduled', fromAccountId: $('schedFrom').value,
      toAccountId: $('schedTo').value || null, externalName: $('schedExternal').value,
      amount: $('schedAmount').value, frequency: $('schedFrequency').value,
      nextDate: $('schedDate').value });
    toast('Payment scheduled'); load();
  } catch (e) { $('schedError').textContent = e.message; }
};
$('runDueBtn').onclick = async () => {
  try {
    const d = await api('POST', { action: 'run_due' });
    toast(d.ran ? 'Ran ' + d.ran + ' due payment(s)' : 'No payments due'); load();
  } catch (e) { toast(e.message); }
};
$('applyInterestBtn').onclick = async () => {
  try {
    const d = await api('POST', { action: 'apply_interest', rate: $('interestRate').value });
    $('interestResult').textContent = d.credited.length
      ? 'Credited ' + gbp(d.total) + ' interest to ' + d.credited.length + ' savings account(s) at ' + d.rate + '% APR.'
      : (d.skipped && d.skipped.length
        ? 'Interest already applied for ' + (d.month || 'this month') + ' — nothing more to credit.'
        : 'No savings balance to credit interest on.');
    load();
  } catch (e) { toast(e.message); }
};
$('convertBtn').onclick = () => {
  const amount = parseFloat($('convAmount').value);
  const from = $('convFrom').value, to = $('convTo').value;
  if (!(amount >= 0)) { $('convResult').textContent = 'Enter a valid amount.'; return; }
  const converted = amount * RATES[from] / RATES[to];
  $('convResult').textContent = money(amount, from) + ' = ' + money(converted, to) + ' (demo rate)';
};
function csvCell(v) { return '"' + String(v ?? '').replace(/"/g, '""') + '"'; }
$('exportCsvBtn').onclick = () => {
  const lines = [['Date', 'Account', 'Type', 'Category', 'Note', 'Counterparty', 'Amount', 'Balance after'].join(',')];
  for (const t of state.transactions) {
    lines.push([new Date(t.createdAt).toISOString(), accountName(t.accountId), t.type,
      t.category || 'Other', t.note, t.counterparty,
      (INFLOW.includes(t.type) ? t.amount : -t.amount), t.balanceAfter ?? '']
      .map(csvCell).join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'linn-bank-statement.csv';
  a.click(); URL.revokeObjectURL(a.href);
  toast('Statement CSV downloaded');
};
$('printStatementBtn').onclick = () => {
  const box = $('printStatement'); box.textContent = '';
  box.appendChild(el('h2', 'Linn Bank — Statement (DEMO)'));
  box.appendChild(el('p', 'Generated ' + new Date().toLocaleString('en-GB') +
    ' · Total balance ' + gbp(state.totalBalance) + ' (GBP, demo rates)'));
  for (const a of state.accounts)
    box.appendChild(el('p', a.name + ' (' + a.accountNumber + '): ' + money(a.balance, a.currency)));
  for (const t of state.transactions) {
    box.appendChild(el('p', new Date(t.createdAt).toLocaleDateString('en-GB') + ' · ' +
      accountName(t.accountId) + ' · ' + t.type.replace('_', ' ') + ' · ' +
      (t.category || 'Other') + (t.note ? ' · ' + t.note : '') + ' · ' +
      (INFLOW.includes(t.type) ? '+' : '−') + gbp(t.amount)));
  }
  window.print();
};


/* --- Payees, direct debits, credit score, loans, rewards, card details --- */
let currentCardDetails = null;
async function copyText(text, label) {
  try { await navigator.clipboard.writeText(text); toast(label + ' copied'); }
  catch (_) { toast('Copy failed — select and copy manually'); }
}
async function showCardDetails(id) {
  try {
    const d = await api('POST', { action: 'get_card_details', id });
    currentCardDetails = d.card;
    $('cdNumber').textContent = d.card.number;
    $('cdExpiry').textContent = d.card.expiry;
    $('cdCvv').textContent = d.card.cvv;
    $('cdHolder').textContent = d.card.cardholder;
    $('cdAddress').textContent = d.card.billingAddress;
    $('cdAccount').textContent = d.card.accountName + (d.card.frozen ? ' · FROZEN' : '');
    $('cdSortCode').textContent = d.card.sortCode || '—';
    $('cdAccountNumber').textContent = d.card.accountNumber || '—';
    $('cardDetailsNote').textContent = d.card.note;
    $('cardDetails').hidden = false;
    $('cardDetails').scrollIntoView({ behavior: 'smooth' });
    load();
  } catch (e) { toast(e.message); }
}
$('closeCardDetailsBtn').onclick = () => { $('cardDetails').hidden = true; currentCardDetails = null; };
$('copyNumberBtn').onclick = () => {
  if (currentCardDetails) copyText(currentCardDetails.number.replace(/\s/g, ''), 'Card number');
};
$('copyCvvBtn').onclick = () => {
  if (currentCardDetails) copyText(currentCardDetails.cvv, 'CVV');
};
$('copySortCodeBtn').onclick = () => {
  if (currentCardDetails) copyText(currentCardDetails.sortCode || '', 'Sort code');
};
$('copyAccountNumberBtn').onclick = () => {
  if (currentCardDetails) copyText(currentCardDetails.accountNumber || '', 'Account number');
};
function renderPayees() {
  const box = $('payeesList'); box.textContent = '';
  const list = state.payees || [];
  if (!list.length) box.appendChild(el('p', 'No saved payees yet.', 'muted'));
  for (const p of list) {
    const d = el('div', '', 'tx');
    d.appendChild(el('span', '👤', 'tx-icon'));
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', p.name));
    left.appendChild(el('div', (p.sortCode ? p.sortCode + ' · ' : '') +
      (p.accountNumber || 'No account number'), 'muted'));
    d.appendChild(left);
    const del = el('button', 'Delete', 'ghost small');
    del.onclick = async () => {
      if (!confirm('Delete payee "' + p.name + '"?')) return;
      await api('POST', { action: 'delete_payee', id: p.id }); toast('Payee deleted'); load();
    };
    d.appendChild(del); box.appendChild(d);
  }
  const sel = $('payPayeeSelect'), keep = sel.value; sel.textContent = '';
  for (const p of list) { const o = el('option', p.name); o.value = p.id; sel.appendChild(o); }
  if (keep) sel.value = keep;
}
$('createPayeeBtn').onclick = async () => {
  $('payeeError').textContent = '';
  try {
    await api('POST', { action: 'create_payee', name: $('payeeName').value,
      accountNumber: $('payeeAccountNumber').value, sortCode: $('payeeSortCode').value });
    $('payeeName').value = ''; $('payeeAccountNumber').value = ''; $('payeeSortCode').value = '';
    toast('Payee saved'); load();
  } catch (e) { $('payeeError').textContent = e.message; }
};
$('payPayeeBtn').onclick = async () => {
  $('payeeError').textContent = '';
  try {
    const d = await api('POST', { action: 'pay_payee', payeeId: $('payPayeeSelect').value,
      fromAccountId: $('payeeFrom').value, amount: $('payPayeeAmount').value,
      note: $('payPayeeNote').value });
    $('payPayeeAmount').value = ''; $('payPayeeNote').value = '';
    toast('Paid' + (d.pointsEarned ? ' · +' + d.pointsEarned + ' points' : '')); load();
  } catch (e) { $('payeeError').textContent = e.message; }
};
function renderDirectDebits() {
  const box = $('directDebitsList'); box.textContent = '';
  const list = state.directDebits || [];
  if (!list.length) box.appendChild(el('p', 'No direct debits.', 'muted'));
  for (const d of list) {
    const row = el('div', '', 'tx');
    row.appendChild(el('span', '↻', 'tx-icon'));
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', d.name + ' · from ' + accountName(d.fromAccountId) +
      (d.active ? '' : ' · paused · ရပ်ထားသည်')));
    left.appendChild(el('div', 'Day ' + d.dayOfMonth + ' each month' +
      (d.lastRunMonth ? ' · last ran ' + d.lastRunMonth : ''), 'muted'));
    row.append(left, el('strong', gbp(d.amount)));
    const toggle = el('button', d.active ? 'Pause · ရပ်ရန်' : 'Resume · ပြန်စရန်', 'ghost small');
    toggle.onclick = async () => {
      await api('POST', { action: 'toggle_direct_debit', id: d.id });
      toast(d.active ? 'Direct debit paused' : 'Direct debit resumed'); load();
    };
    row.appendChild(toggle);
    box.appendChild(row);
  }
}
$('createDdBtn').onclick = async () => {
  $('ddError').textContent = '';
  try {
    await api('POST', { action: 'create_direct_debit', name: $('ddName').value,
      amount: $('ddAmount').value, fromAccountId: $('ddFrom').value,
      dayOfMonth: $('ddDay').value });
    $('ddName').value = ''; $('ddAmount').value = ''; $('ddDay').value = '';
    toast('Direct debit created'); load();
  } catch (e) { $('ddError').textContent = e.message; }
};
$('runDdBtn').onclick = async () => {
  try {
    const d = await api('POST', { action: 'run_direct_debits' });
    toast(d.ran ? 'Ran ' + d.ran + ' direct debit(s)' : 'No direct debits due'); load();
  } catch (e) { toast(e.message); }
};
function renderCreditScore() {
  const cs = state.creditScore;
  if (!cs) return;
  $('creditScore').textContent = cs.score + ' / 999';
  $('creditBand').textContent = cs.band;
  $('creditNote').textContent = cs.note || '';
  const box = $('creditFactors'); box.textContent = '';
  for (const f of cs.factors || []) {
    const row = el('div', '', 'tx');
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', f.label));
    left.appendChild(el('div', f.detail, 'muted'));
    row.append(left, el('strong', (f.points >= 0 ? '+' : '') + f.points,
      f.points >= 0 ? 'green' : 'red'));
    box.appendChild(row);
  }
  chartBars($('creditHistory'), (cs.history || []).map(h =>
    ({ label: h.date, value: h.score, text: String(h.score) })));
}
function renderLoans() {
  const box = $('loansList'); box.textContent = '';
  const list = state.loans || [];
  if (!list.length) box.appendChild(el('p', 'No loans yet.', 'muted'));
  for (const l of list) {
    const d = el('div', '', 'account');
    const top = el('div', '', 'row between');
    top.appendChild(el('strong', gbp(l.amount) + ' loan · ' + l.status));
    top.appendChild(el('span', l.status === 'active' ? gbp(l.outstanding) + ' left' : '', 'bal'));
    d.appendChild(top);
    d.appendChild(el('div', (l.purpose || 'Personal loan') + ' · ' + l.termMonths +
      ' months · ' + l.apr + '% APR · ' + gbp(l.monthlyPayment) + '/month' +
      (l.status === 'active' ? ' · ' + l.paymentsRemaining + ' payment(s) left' : '') +
      (l.reason ? ' · ' + l.reason : ''), 'muted'));
    if (l.status === 'active') {
      const total = l.totalRepayable || 1;
      const pct = Math.min(100, Math.round((l.repaid || 0) / total * 100));
      const bar = el('div', '', 'bar'), fill = el('i');
      fill.style.width = Math.max(2, pct) + '%'; bar.appendChild(fill); d.appendChild(bar);
      const row = el('div', '', 'row');
      const amt = document.createElement('input');
      amt.type = 'number'; amt.min = '0'; amt.step = '0.01';
      amt.value = Math.min(l.monthlyPayment, l.outstanding); amt.className = 'limit-input';
      amt.setAttribute('aria-label', 'Repayment amount');
      const repay = el('button', 'Make repayment', 'ghost small');
      repay.onclick = async () => {
        try {
          const r = await api('POST', { action: 'repay_loan', loanId: l.id, amount: amt.value });
          toast(r.loan.status === 'repaid' ? 'Loan fully repaid 🎉' : 'Repayment made'); load();
        } catch (e) { toast(e.message); }
      };
      row.append(amt, repay); d.appendChild(row);
    }
    box.appendChild(d);
  }
}
$('applyLoanBtn').onclick = async () => {
  $('loanError').textContent = ''; $('loanApplyResult').textContent = '';
  try {
    const d = await api('POST', { action: 'apply_loan', accountId: $('loanAccount').value,
      amount: $('loanApplyAmount').value, termMonths: $('loanTerm').value,
      purpose: $('loanPurpose').value });
    $('loanApplyResult').textContent = d.loan.status === 'active'
      ? 'Approved ✓ ' + gbp(d.loan.amount) + ' paid into your account · ' +
        gbp(d.loan.monthlyPayment) + '/month for ' + d.loan.termMonths +
        ' months at ' + d.loan.apr + '% APR (credit score ' + d.creditScore + ').'
      : 'Declined — ' + d.loan.reason;
    load();
  } catch (e) { $('loanError').textContent = e.message; }
};
function renderRewards() {
  const r = state.rewards;
  if (!r) return;
  $('rewardsPoints').textContent = r.points + ' pts';
  $('rewardsValue').textContent = '= ' + gbp(r.cashbackValue) + ' cashback';
  $('rewardsRate').textContent = r.rate || '';
  const box = $('rewardsHistory'); box.textContent = '';
  if (!r.history.length) box.appendChild(el('p', 'No points yet — spend to earn.', 'muted'));
  for (const h of r.history.slice(0, 20)) {
    const row = el('div', '', 'tx');
    row.appendChild(el('span', '★', 'tx-icon ' + (h.points >= 0 ? 'in' : 'out')));
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', h.description || h.type));
    left.appendChild(el('div', new Date(h.createdAt).toLocaleString('en-GB'), 'muted'));
    row.append(left, el('strong', (h.points >= 0 ? '+' : '') + h.points + ' pts',
      h.points >= 0 ? 'green' : 'red'));
    box.appendChild(row);
  }
}
$('redeemBtn').onclick = async () => {
  try {
    const d = await api('POST', { action: 'redeem_rewards',
      accountId: $('redeemAccount').value, points: $('redeemPoints').value });
    $('redeemPoints').value = '';
    toast('Cashback ' + gbp(d.cashback) + ' credited'); load();
  } catch (e) { toast(e.message); }
};

/* --- Budgets + cashflow forecast (EN / မြန်မာ) --- */
function renderBudgets() {
  const data = state.budgets || { budgets: [], categories: [] };
  const sel = $('budgetCategory'), keep = sel.value; sel.textContent = '';
  for (const c of data.categories || []) { const o = el('option', c); o.value = c; sel.appendChild(o); }
  if (keep) sel.value = keep;
  const box = $('budgetsList'); box.textContent = '';
  if (!data.budgets.length) {
    box.appendChild(el('p', 'No budgets yet — set a monthly limit below. · ဘတ်ဂျက် မရှိသေးပါ။', 'muted'));
    return;
  }
  for (const b of data.budgets) {
    const d = el('div', '', 'account');
    const top = el('div', '', 'row between');
    top.appendChild(el('strong', b.category +
      (b.overBudget ? ' ⚠️ over budget · ကျော်နေသည်' : b.nearLimit ? ' ⚠️ near limit · နီးနေသည်' : '')));
    top.appendChild(el('span', gbp(b.spent) + ' / ' + gbp(b.monthlyLimit), 'bal'));
    d.appendChild(top);
    d.appendChild(el('div', b.percent + '% used · ' + gbp(Math.abs(b.remaining)) +
      (b.remaining >= 0 ? ' left · ကျန်သည်' : ' over · ကျော်သည်'), 'muted'));
    const bar = el('div', '', 'bar'), fill = el('i');
    fill.style.width = Math.max(2, Math.min(100, b.percent)) + '%';
    if (b.overBudget) fill.style.background = '#dc2626';
    bar.appendChild(fill); d.appendChild(bar);
    const del = el('button', 'Remove · ဖယ်ရှားရန်', 'ghost small');
    del.onclick = async () => {
      await api('POST', { action: 'delete_budget', id: b.id });
      toast('Budget removed'); load();
    };
    d.appendChild(del); box.appendChild(d);
  }
}
$('setBudgetBtn').onclick = async () => {
  $('budgetError').textContent = '';
  try {
    await api('POST', { action: 'set_budget', category: $('budgetCategory').value,
      monthlyLimit: $('budgetLimit').value });
    $('budgetLimit').value = ''; toast('Budget set · ဘတ်ဂျက် သတ်မှတ်ပြီး'); load();
  } catch (e) { $('budgetError').textContent = e.message; }
};
function renderCashflow() {
  const c = state.cashflow;
  const box = $('cashflowList'); box.textContent = '';
  if (!c) return;
  $('cashflowSummary').textContent =
    'Next ' + c.days + ' days (' + c.from + ' → ' + c.to + '): out ' + gbp(c.forecastOut) +
    ' · balance ' + gbp(c.currentBalanceGBP) + ' → projected ' + gbp(c.projectedBalanceGBP) +
    (c.shortfall ? ' ⚠️ shortfall · ငွေ မလောက်နိုင်ပါ' : '') +
    ' · နောက် ' + c.days + ' ရက် ခန့်မှန်းချက် (DEMO, no real money)';
  if (!c.items.length) {
    box.appendChild(el('p', 'No scheduled payments, direct debits or loan repayments due. · ပေးရန်ရှိတာ မရှိပါ။', 'muted'));
    return;
  }
  for (const i of c.items) {
    const row = el('div', '', 'tx');
    row.appendChild(el('span', '◷', 'tx-icon'));
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', i.label));
    left.appendChild(el('div', i.date + ' · from ' + accountName(i.accountId), 'muted'));
    row.append(left, el('strong', '−' + gbp(i.amount)));
    box.appendChild(row);
  }
}


/* --- Safe-to-spend, subscriptions, round-ups, split bills (EN / မြန်မာ, DEMO) --- */
function renderSafeAndSubs() {
  const s = state.safeToSpend;
  if (s) {
    $('safeAmount').textContent = gbp(s.safeToSpend);
    $('safePerDay').textContent = gbp(s.safePerDay) + ' / day · တစ်ရက်';
    $('safeNote').textContent = 'Balance ' + gbp(s.totalBalanceGBP) +
      ' − 30-day outflows ' + gbp(s.forecastOut30d) +
      ' − goals ' + gbp(s.goalMonthlyNeeded) + '/month' +
      (s.shortfall ? ' ⚠️ shortfall · ငွေ မလောက်နိုင်ပါ' : '') +
      ' · ' + s.daysLeftInMonth + ' days left this month (DEMO)';
  }
  const box = $('subscriptionsList'); box.textContent = '';
  const subs = (state.subscriptions && state.subscriptions.subscriptions) || [];
  if (!subs.length) {
    box.appendChild(el('p', 'No recurring payments detected yet. · မတွေ့သေးပါ။', 'muted'));
    return;
  }
  box.appendChild(el('p', 'Estimated ' + gbp(state.subscriptions.monthlyTotal) +
    '/month in subscriptions · လစဉ် ခန့်မှန်း', 'muted'));
  for (const x of subs) {
    const row = el('div', '', 'tx');
    row.appendChild(el('span', '↻', 'tx-icon'));
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', x.label + ' · ' + x.cadence + ' · ×' + x.occurrences));
    left.appendChild(el('div', 'next expected ' + (x.nextExpected || '—') +
      ' · ' + gbp(x.monthlyCost) + '/month', 'muted'));
    row.append(left, el('strong', gbp(x.avgAmount)));
    box.appendChild(row);
  }
}
function renderRoundups() {
  const r = state.roundups; if (!r) return;
  const s = r.settings || {};
  if (s.sourceAccountId) $('roundupSource').value = s.sourceAccountId;
  if (s.targetAccountId) $('roundupTarget').value = s.targetAccountId;
  $('roundupMultiplier').value = String(s.multiplier || 1);
  $('roundupToggleBtn').textContent = s.enabled
    ? 'Turn off round-ups · ပိတ်ရန်' : 'Turn on round-ups · ဖွင့်ရန်';
  $('roundupSummary').textContent = (s.enabled ? 'On ×' + s.multiplier : 'Off') +
    ' · pending ' + gbp(r.pendingTotal || 0) + ' from ' + (r.pending || []).length +
    ' purchase(s) · saved so far ' + gbp(r.totalSaved || 0) +
    ' · အပိုငွေ စုဆောင်းမှု (DEMO, no real money)';
  const box = $('roundupHistory'); box.textContent = '';
  for (const h of (r.history || []).slice(0, 10)) {
    const row = el('div', '', 'tx');
    row.appendChild(el('span', '◍', 'tx-icon in'));
    const left = el('div', '', 'tx-main');
    left.appendChild(el('div', 'Round-up saved · စုပြီး'));
    left.appendChild(el('div', new Date(h.createdAt).toLocaleString('en-GB'), 'muted'));
    row.append(left, el('strong', '+' + gbp(h.amount), 'green'));
    box.appendChild(row);
  }
}
$('roundupToggleBtn').onclick = async () => {
  $('roundupError').textContent = '';
  const enabled = !(state.roundups && state.roundups.settings.enabled);
  try {
    await api('POST', { action: 'set_roundup', enabled,
      sourceAccountId: $('roundupSource').value, targetAccountId: $('roundupTarget').value,
      multiplier: $('roundupMultiplier').value });
    toast(enabled ? 'Round-ups on · ဖွင့်ပြီး' : 'Round-ups off · ပိတ်ပြီး'); load();
  } catch (e) { $('roundupError').textContent = e.message; }
};
$('roundupApplyBtn').onclick = async () => {
  $('roundupError').textContent = '';
  try {
    const d = await api('POST', { action: 'apply_roundups' });
    toast(d.applied ? 'Saved ' + gbp(d.total) + ' from ' + d.applied + ' purchase(s)'
      : 'No new spending to round up'); load();
  } catch (e) { $('roundupError').textContent = e.message; }
};
function renderPaymentRequests() {
  const box = $('paymentRequestsList'); box.textContent = '';
  const list = state.paymentRequests || [];
  if (!list.length) {
    box.appendChild(el('p', 'No split bills yet. · မရှိသေးပါ။', 'muted'));
    return;
  }
  for (const r of list) {
    const d = el('div', '', 'account');
    const top = el('div', '', 'row between');
    top.appendChild(el('strong', r.title + (r.status === 'settled' ? ' ✓ settled · ပြီးပြီ' : '')));
    top.appendChild(el('span', gbp(r.perPerson) + ' each', 'bal'));
    d.appendChild(top);
    d.appendChild(el('div', 'Total ' + gbp(r.total) + ' · ' + r.people + ' people · ' +
      r.paidCount + '/' + (r.people - 1) + ' friends paid · collected ' + gbp(r.collected), 'muted'));
    if (r.status === 'open') {
      const btn = el('button', 'Record a payment · ငွေလက်ခံပြီး', 'ghost small');
      btn.onclick = async () => {
        try {
          const x = await api('POST', { action: 'settle_payment_request', id: r.id });
          toast('Received ' + gbp(x.received)); load();
        } catch (e) { toast(e.message); }
      };
      d.appendChild(btn);
    }
    box.appendChild(d);
  }
}
$('createSplitBtn').onclick = async () => {
  $('splitError').textContent = '';
  try {
    await api('POST', { action: 'create_payment_request', title: $('splitTitle').value,
      total: $('splitTotal').value, people: $('splitPeople').value,
      accountId: $('splitAccount').value });
    $('splitTitle').value = ''; $('splitTotal').value = '';
    toast('Split bill created · ဖန်တီးပြီး'); load();
  } catch (e) { $('splitError').textContent = e.message; }
};

function renderInsights() {
  const box = $('insightsList'); if (!box) return; box.textContent = '';
  const x = state.insights;
  if (!x) { box.appendChild(el('p', 'No insights yet. · မရှိသေးပါ။', 'muted')); return; }
  box.appendChild(el('p', x.month + ' · in ' + gbp(x.totalIn) + ' · out ' + gbp(x.totalOut) +
    ' · net ' + gbp(x.net) + ' (DEMO)', 'muted'));
  for (const line of x.insights || []) box.appendChild(el('p', '💡 ' + line));
  for (const c of (x.categoryChanges || []).slice(0, 5)) {
    if (!c.thisMonth && !c.prevMonth) continue;
    box.appendChild(el('div', c.category + ': ' + gbp(c.thisMonth) + ' vs ' + gbp(c.prevMonth) +
      ' last month' + (c.spike ? ' ⚠️ spike · တက်နေသည်' : ''), 'muted'));
  }
  for (const d of x.possibleDuplicates || [])
    box.appendChild(el('p', '⚠️ Possible duplicate · ထပ်နေနိုင်သည်: ' + gbp(d.amount) +
      (d.note ? ' · ' + d.note : '') + ' ×' + d.count + ' on ' + d.date));
}
function renderAlertRules() {
  const box = $('alertRulesList'); if (!box) return; box.textContent = '';
  const rules = (state.alertRules && state.alertRules.rules) || [];
  if (!rules.length) {
    box.appendChild(el('p', 'No alert rules yet. · မရှိသေးပါ။', 'muted')); return;
  }
  for (const r of rules) {
    const d = el('div', '', 'account');
    const top = el('div', '', 'row between');
    top.appendChild(el('strong', (r.accountId ? accountName(r.accountId) : 'All accounts · အားလုံး') +
      ' below ' + gbp(r.threshold) + (r.triggered ? ' ⚠️ triggered · သတိပေးချက်' : '')));
    top.appendChild(el('span', gbp(r.balanceGBP), 'bal'));
    d.appendChild(top);
    const del = el('button', 'Remove · ဖယ်ရှားရန်', 'ghost small');
    del.onclick = async () => {
      try { await api('POST', { action: 'delete_alert_rule', id: r.id }); toast('Alert removed'); load(); }
      catch (e) { toast(e.message); }
    };
    d.appendChild(del); box.appendChild(d);
  }
}

function renderNetWorthAndGoals() {
  const trend = state.netWorthTrend || {};
  const box = $('netWorthTrend');
  if (box) {
    box.textContent = '';
    box.appendChild(el('p', 'Net-worth trend (DEMO) · change ' + gbp(trend.changeGBP || 0) +
      (trend.changePct != null ? ' (' + trend.changePct + '%)' : ''), 'muted'));
    (trend.series || []).forEach(s => box.appendChild(el('p',
      s.month + ' · ' + gbp(s.balanceGBP) + ' · net ' + gbp(s.netChangeGBP))));
  }
  const gf = state.goalForecast || {};
  const gbox = $('goalForecast');
  if (gbox) {
    gbox.textContent = '';
    gbox.appendChild(el('p', 'Goal forecast (DEMO) · total remaining ' +
      gbp(gf.totalRemaining || 0), 'muted'));
    (gf.goals || []).forEach(g => gbox.appendChild(el('p',
      g.name + ' · remaining ' + gbp(g.remaining) +
      (g.monthsToGoal != null ? ' · ~' + g.monthsToGoal + ' months' +
        (g.projectedDate ? ' (' + g.projectedDate + ')' : '') : ' · set a monthly saving') +
      (g.onTrack === true ? ' · on track ✓' : g.onTrack === false ? ' · behind deadline' : ''))));
    if (!(gf.goals || []).length) gbox.appendChild(el('p', 'No goals yet. · မရှိပါ။', 'muted'));
  }
  const sel = $('simLoan');
  if (sel) {
    const keep = sel.value; sel.textContent = '';
    (state.loans || []).filter(l => l.status === 'active' || l.outstanding > 0)
      .forEach(l => { const o = el('option', 'Loan #' + l.id + ' · ' + gbp(l.outstanding) +
        ' · ' + l.apr + '% APR'); o.value = l.id; sel.appendChild(o); });
    if (keep) sel.value = keep;
  }
}
async function simulateLoan() {
  $('simLoanError').textContent = '';
  try {
    const d = await api('POST', { action: 'simulate_loan_overpayment',
      loan_id: $('simLoan').value ? Number($('simLoan').value) : undefined,
      extraMonthly: Number($('simExtra').value) || 0 });
    const box = $('simLoanResult'); box.textContent = '';
    box.appendChild(el('p', 'DEMO simulation · baseline ' +
      (d.baseline.months == null ? 'never pays off' : d.baseline.months + ' months') +
      ' → with extra ' + (d.withExtra.months == null ? 'never pays off' : d.withExtra.months + ' months')));
    if (d.monthsSaved != null) box.appendChild(el('p',
      'Saves ' + d.monthsSaved + ' months and ' + gbp(d.interestSaved || 0) + ' interest (demo).'));
  } catch (e) { $('simLoanError').textContent = e.message; }
}

function renderDisputes() {
  const box = $('disputesList'); if (!box) return; box.textContent = '';
  const list = (state.disputes && state.disputes.disputes) || [];
  if (!list.length) {
    box.appendChild(el('p', 'No disputes. · မရှိပါ။', 'muted')); return;
  }
  for (const d0 of list) {
    const d = el('div', '', 'account');
    const top = el('div', '', 'row between');
    top.appendChild(el('strong', 'Dispute #' + d0.id + ' · tx #' + d0.transactionId + ' · ' + d0.status));
    if (d0.transaction) top.appendChild(el('span', gbp(d0.transaction.amount), 'bal'));
    d.appendChild(top);
    d.appendChild(el('div', d0.reason + (d0.note ? ' — ' + d0.note : ''), 'muted'));
    if (d0.status === 'open' || d0.status === 'investigating') {
      const row = el('div', '', 'row');
      for (const [label, status] of [['Investigate · စစ်ဆေးရန်', 'investigating'],
                                     ['Resolve · ဖြေရှင်းပြီး', 'resolved'],
                                     ['Reject · ပယ်ချရန်', 'rejected']]) {
        if (status === d0.status) continue;
        const b = el('button', label, 'ghost small');
        b.onclick = async () => {
          try { await api('POST', { action: 'update_dispute', id: d0.id, status }); toast('Dispute ' + status); load(); }
          catch (e) { toast(e.message); }
        };
        row.appendChild(b);
      }
      d.appendChild(row);
    }
    box.appendChild(d);
  }
}
$('createAlertRuleBtn').onclick = async () => {
  $('alertRuleError').textContent = '';
  try {
    await api('POST', { action: 'set_alert_rule', threshold: $('alertThreshold').value,
      accountId: $('alertRuleAccount').value || null });
    $('alertThreshold').value = ''; toast('Alert set · သတ်မှတ်ပြီး'); load();
  } catch (e) { $('alertRuleError').textContent = e.message; }
};
$('simLoanBtn').onclick = simulateLoan;
$('createDisputeBtn').onclick = async () => {
  $('disputeError').textContent = '';
  try {
    await api('POST', { action: 'create_dispute', transactionId: $('disputeTx').value,
      reason: $('disputeReason').value });
    $('disputeReason').value = ''; toast('Dispute raised · တင်ပြပြီး'); load();
  } catch (e) { $('disputeError').textContent = e.message; }
};

if (pw()) $('loginBtn').click();
