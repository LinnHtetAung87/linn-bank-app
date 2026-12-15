'use strict';
const B = require('./_bank');
function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}
async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = ''; for await (const c of req) raw += c;
  return raw ? JSON.parse(raw) : {};
}
module.exports = async (req, res) => {
  if (!B.passwordMatches(req.headers['x-admin-password'], process.env.ADMIN_PASSWORD))
    return send(res, 401, { error: 'Unauthorized' });
  const db = B.getPool();
  try {
    await B.ensure(db);
    if (req.method === 'GET') {
      const sum = await B.summary(db);
      const tx = await db.query('SELECT * FROM bank_transactions ORDER BY id DESC LIMIT 300');
      const cards = await db.query('SELECT * FROM bank_cards ORDER BY id');
      const goals = await db.query('SELECT * FROM bank_goals ORDER BY id');
      const scheduled = await db.query('SELECT * FROM bank_scheduled ORDER BY next_date, id');
      const notifs = await db.query('SELECT * FROM bank_notifications ORDER BY id DESC LIMIT 50');
      const payees = await db.query('SELECT * FROM bank_payees ORDER BY name, id');
      const directDebits = await db.query('SELECT * FROM bank_direct_debits ORDER BY day_of_month, id');
      const loans = await db.query('SELECT * FROM bank_loans ORDER BY id DESC');
      const emailQueue = await B.emailQueueStats(db);
      return send(res, 200, { ...sum,
        integrations: { ...B.integrationsStatus(),
          emailQueueQueued: emailQueue.queued, emailQueueSent: emailQueue.sent,
          emailQueueTotal: emailQueue.total },
        emailQueue,
        transactions: tx.rows.map(B.txRow),
        cards: cards.rows.map(B.cardRow),
        goals: goals.rows.map(B.goalRow),
        scheduled: scheduled.rows.map(B.scheduledRow),
        notifications: notifs.rows.map(n => ({ id: n.id, message: n.message,
          isRead: n.is_read, createdAt: n.created_at })),
        unreadNotifications: notifs.rows.filter(n => !n.is_read).length,
        payees: payees.rows.map(B.payeeRow),
        directDebits: directDebits.rows.map(B.directDebitRow),
        loans: loans.rows.map(B.loanRow),
        creditScore: await B.creditScore(db),
        rewards: await B.getRewards(db),
        budgets: await B.getBudgets(db),
        cashflow: await B.cashflowForecast(db, 30),
        roundups: await B.getRoundups(db),
        subscriptions: await B.getSubscriptions(db),
        safeToSpend: await B.safeToSpend(db),
        paymentRequests: (await B.listPaymentRequests(db)).requests,
        insights: await B.getSpendingInsights(db),
        alertRules: await B.getAlertRules(db),
        disputes: await B.listDisputes(db),
        netWorthTrend: await B.getNetWorthTrend(db, 6),
        goalForecast: await B.getGoalForecast(db),
        analytics: await B.analytics(db) });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
    const b = await body(req), action = b.action;
    if (action === 'get_integrations') {
      const emailQueue = await B.emailQueueStats(db);
      return send(res, 200, { ok: true,
        integrations: { ...B.integrationsStatus(),
          emailQueueQueued: emailQueue.queued, emailQueueSent: emailQueue.sent,
          emailQueueTotal: emailQueue.total },
        emailQueue });
    }
    if (action === 'create_account') {
      const name = String(b.name || '').trim().slice(0, 80);
      const type = b.type === 'savings' ? 'savings' : 'current';
      const opening = b.openingBalance === undefined || b.openingBalance === '' ? 0 : B.num(b.openingBalance);
      if (!name) return send(res, 400, { error: 'Account name is required' });
      if (!Number.isFinite(opening) || opening < 0) return send(res, 400, { error: 'Opening balance must be 0 or more' });
      const number = 'LN' + String(Math.floor(10000000 + Math.random() * 90000000));
      const currency = B.cleanCurrency(b.currency);
      const r = await db.query(
        'INSERT INTO bank_accounts(name,type,account_number,balance,currency,sort_code) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
        [name, type, number, opening, currency, B.genSortCode()]);
      if (opening > 0) await db.query(
        `INSERT INTO bank_transactions(account_id,type,amount,note,balance_after,category) VALUES($1,'deposit',$2,'Opening balance',$2,'Income')`,
        [r.rows[0].id, opening]);
      return send(res, 200, { ok: true, account: B.acctRow(r.rows[0]) });
    }
    if (action === 'delete_account') {
      const a = await B.getAccount(db, b.id);
      if (!a) return send(res, 404, { error: 'Account not found' });
      if (parseFloat(a.balance) !== 0) return send(res, 400, { error: 'Balance must be £0 before deleting' });
      await db.query('DELETE FROM bank_accounts WHERE id=$1', [b.id]);
      return send(res, 200, { ok: true });
    }
    if (action === 'toggle_freeze') {
      const r = await db.query('UPDATE bank_accounts SET frozen=NOT frozen WHERE id=$1 RETURNING *', [b.id]);
      if (!r.rows[0]) return send(res, 404, { error: 'Account not found' });
      return send(res, 200, { ok: true, account: B.acctRow(r.rows[0]) });
    }
    if (action === 'deposit' || action === 'withdraw') {
      const amount = B.validAmount(b.amount);
      if (!amount) return send(res, 400, { error: 'Amount must be more than 0' });
      const fn = action === 'deposit' ? B.deposit : B.withdraw;
      return send(res, 200, { ok: true, ...(await fn(db, b.accountId, amount, String(b.note || '').slice(0, 120), b.category)) });
    }
    if (action === 'transfer') {
      const amount = B.validAmount(b.amount);
      if (!amount) return send(res, 400, { error: 'Amount must be more than 0' });
      return send(res, 200, { ok: true, ...(await B.transfer(db, b.fromId, b.toId, amount, String(b.note || '').slice(0, 120), b.category)) });
    }
    if (action === 'issue_card') {
      const a = await B.getAccount(db, b.accountId);
      if (!a) return send(res, 404, { error: 'Account not found' });
      const fullNumber = B.genCardNumber();
      const cvv = String(Math.floor(100 + Math.random() * 900));
      const exp = new Date(); exp.setFullYear(exp.getFullYear() + 4);
      const expiry = String(exp.getMonth() + 1).padStart(2, '0') + '/' + String(exp.getFullYear()).slice(2);
      const r = await db.query(
        `INSERT INTO bank_cards(account_id,masked,expiry,full_number,cvv,cardholder,billing_address)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [b.accountId, '•••• •••• •••• ' + fullNumber.slice(-4), expiry,
         fullNumber, cvv, a.name, 'Demo address — 1 Example Street, London']);
      return send(res, 200, { ok: true, card: { id: r.rows[0].id, masked: r.rows[0].masked, expiry } });
    }
    if (action === 'get_card_details') {
      return send(res, 200, { ok: true, card: await B.cardDetails(db, b.id) });
    }
    if (action === 'toggle_card') {
      const r = await db.query('UPDATE bank_cards SET frozen=NOT frozen WHERE id=$1 RETURNING *', [b.id]);
      if (!r.rows[0]) return send(res, 404, { error: 'Card not found' });
      return send(res, 200, { ok: true, frozen: r.rows[0].frozen });
    }

    if (action === 'create_goal') {
      const name = String(b.name || '').trim().slice(0, 80);
      const target = B.validAmount(b.target);
      if (!name) return send(res, 400, { error: 'Goal name is required' });
      if (!target) return send(res, 400, { error: 'Target must be more than 0' });
      const a = await B.getAccount(db, b.accountId);
      if (!a) return send(res, 404, { error: 'Account not found' });
      const deadline = /^\d{4}-\d{2}-\d{2}$/.test(b.deadline || '') ? b.deadline : null;
      const r = await db.query('INSERT INTO bank_goals(name,account_id,target,deadline) VALUES($1,$2,$3,$4) RETURNING *',
        [name, b.accountId, target, deadline]);
      return send(res, 200, { ok: true, goal: B.goalRow(r.rows[0]) });
    }
    if (action === 'add_to_goal') {
      const amount = B.validAmount(b.amount);
      if (!amount) return send(res, 400, { error: 'Amount must be more than 0' });
      return send(res, 200, { ok: true, ...(await B.addToGoal(db, b.goalId, amount)) });
    }
    if (action === 'delete_goal') {
      await db.query('DELETE FROM bank_goals WHERE id=$1', [b.id]);
      return send(res, 200, { ok: true });
    }
    if (action === 'create_scheduled') {
      const amount = B.validAmount(b.amount);
      if (!amount) return send(res, 400, { error: 'Amount must be more than 0' });
      const from = await B.getAccount(db, b.fromAccountId);
      if (!from) return send(res, 404, { error: 'From account not found' });
      const externalName = String(b.externalName || '').trim().slice(0, 80);
      let toId = null;
      if (b.toAccountId) {
        const to = await B.getAccount(db, b.toAccountId);
        if (!to) return send(res, 404, { error: 'To account not found' });
        if (String(b.toAccountId) === String(b.fromAccountId))
          return send(res, 400, { error: 'Choose two different accounts' });
        toId = b.toAccountId;
      } else if (!externalName) return send(res, 400, { error: 'Choose a destination account or external name' });
      const frequency = b.frequency === 'weekly' ? 'weekly' : 'monthly';
      const nextDate = /^\d{4}-\d{2}-\d{2}$/.test(b.nextDate || '')
        ? b.nextDate : new Date().toISOString().slice(0, 10);
      const r = await db.query(
        `INSERT INTO bank_scheduled(from_account_id,to_account_id,external_name,amount,frequency,next_date)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
        [b.fromAccountId, toId, externalName, amount, frequency, nextDate]);
      return send(res, 200, { ok: true, scheduled: B.scheduledRow(r.rows[0]) });
    }
    if (action === 'cancel_scheduled') {
      await db.query('UPDATE bank_scheduled SET active=FALSE WHERE id=$1', [b.id]);
      return send(res, 200, { ok: true });
    }
    if (action === 'run_due') {
      return send(res, 200, { ok: true, ...(await B.runDuePayments(db)) });
    }
    if (action === 'mark_notifications_read') {
      await db.query('UPDATE bank_notifications SET is_read=TRUE WHERE is_read=FALSE');
      return send(res, 200, { ok: true });
    }
    if (action === 'update_card_controls') {
      const limit = b.monthlyLimit === undefined || b.monthlyLimit === '' ? null : B.num(b.monthlyLimit);
      if (limit !== null && (!Number.isFinite(limit) || limit < 0))
        return send(res, 400, { error: 'Monthly limit must be 0 or more' });
      const r = await db.query(
        `UPDATE bank_cards SET online_payments=COALESCE($1,online_payments),
           atm=COALESCE($2,atm), contactless=COALESCE($3,contactless),
           monthly_limit=COALESCE($4,monthly_limit) WHERE id=$5 RETURNING *`,
        [typeof b.onlinePayments === 'boolean' ? b.onlinePayments : null,
         typeof b.atm === 'boolean' ? b.atm : null,
         typeof b.contactless === 'boolean' ? b.contactless : null, limit, b.id]);
      if (!r.rows[0]) return send(res, 404, { error: 'Card not found' });
      return send(res, 200, { ok: true, card: B.cardRow(r.rows[0]) });
    }
    if (action === 'apply_interest') {
      return send(res, 200, { ok: true, ...(await B.applyInterest(db, parseFloat(b.rate))) });
    }

    if (action === 'create_payee') {
      const name = String(b.name || '').trim().slice(0, 80);
      if (!name) return send(res, 400, { error: 'Payee name is required' });
      const r = await db.query(
        'INSERT INTO bank_payees(name,account_number,sort_code) VALUES($1,$2,$3) RETURNING *',
        [name, String(b.accountNumber || '').trim().slice(0, 20),
         String(b.sortCode || '').trim().slice(0, 10)]);
      return send(res, 200, { ok: true, payee: B.payeeRow(r.rows[0]) });
    }
    if (action === 'delete_payee') {
      await db.query('DELETE FROM bank_payees WHERE id=$1', [b.id]);
      return send(res, 200, { ok: true });
    }
    if (action === 'pay_payee') {
      const amount = B.validAmount(b.amount);
      if (!amount) return send(res, 400, { error: 'Amount must be more than 0' });
      return send(res, 200, { ok: true,
        ...(await B.payPayee(db, b.payeeId, b.fromAccountId, amount, String(b.note || '').slice(0, 120))) });
    }
    if (action === 'create_direct_debit') {
      const name = String(b.name || '').trim().slice(0, 80);
      const amount = B.validAmount(b.amount);
      const day = Math.floor(parseFloat(b.dayOfMonth));
      if (!name) return send(res, 400, { error: 'Direct debit name is required' });
      if (!amount) return send(res, 400, { error: 'Amount must be more than 0' });
      if (!Number.isFinite(day) || day < 1 || day > 31)
        return send(res, 400, { error: 'Day of month must be 1–31' });
      const from = await B.getAccount(db, b.fromAccountId);
      if (!from) return send(res, 404, { error: 'From account not found' });
      const r = await db.query(
        `INSERT INTO bank_direct_debits(name,amount,from_account_id,day_of_month)
         VALUES($1,$2,$3,$4) RETURNING *`, [name, amount, b.fromAccountId, day]);
      return send(res, 200, { ok: true, directDebit: B.directDebitRow(r.rows[0]) });
    }
    if (action === 'cancel_direct_debit') {
      await db.query('UPDATE bank_direct_debits SET active=FALSE WHERE id=$1', [b.id]);
      return send(res, 200, { ok: true });
    }
    if (action === 'run_direct_debits') {
      return send(res, 200, { ok: true, ...(await B.runDirectDebits(db)) });
    }
    if (action === 'apply_loan') {
      const amount = B.validAmount(b.amount);
      if (!amount) return send(res, 400, { error: 'Amount must be more than 0' });
      return send(res, 200, { ok: true,
        ...(await B.applyLoan(db, b.accountId, amount, b.termMonths, b.purpose)) });
    }
    if (action === 'repay_loan') {
      const amount = B.validAmount(b.amount);
      if (!amount) return send(res, 400, { error: 'Amount must be more than 0' });
      return send(res, 200, { ok: true, ...(await B.repayLoan(db, b.loanId, amount)) });
    }
    if (action === 'redeem_rewards') {
      return send(res, 200, { ok: true,
        ...(await B.redeemRewards(db, b.accountId, b.points)) });
    }
    if (action === 'set_budget') {
      return send(res, 200, { ok: true,
        ...(await B.setBudget(db, String(b.category || ''), b.monthlyLimit)) });
    }
    if (action === 'delete_budget') {
      return send(res, 200, { ok: true, ...(await B.deleteBudget(db, b.id)) });
    }
    if (action === 'get_cashflow') {
      return send(res, 200, { ok: true, cashflow: await B.cashflowForecast(db, b.days) });
    }
    if (action === 'set_roundup') {
      return send(res, 200, { ok: true, ...(await B.setRoundup(db, b)) });
    }
    if (action === 'apply_roundups') {
      return send(res, 200, { ok: true, ...(await B.applyRoundups(db)) });
    }
    if (action === 'create_payment_request') {
      return send(res, 200, { ok: true, ...(await B.createPaymentRequest(db, b)) });
    }
    if (action === 'settle_payment_request') {
      return send(res, 200, { ok: true, ...(await B.settlePaymentRequest(db, b.id)) });
    }
    if (action === 'toggle_scheduled') {
      // Pause/resume. Resuming a payment whose date passed while paused
      // makes it due today (not backdated), so it runs once on next run-due.
      const r = await db.query(
        `UPDATE bank_scheduled SET active=NOT active,
           next_date=CASE WHEN NOT active AND next_date < CURRENT_DATE
                          THEN CURRENT_DATE ELSE next_date END
         WHERE id=$1 RETURNING *`, [b.id]);
      if (!r.rows[0]) return send(res, 404, { error: 'Scheduled payment not found' });
      return send(res, 200, { ok: true, scheduled: B.scheduledRow(r.rows[0]) });
    }
    if (action === 'toggle_direct_debit') {
      // Pause/resume. last_run_month is kept, so resuming in a month it
      // already collected cannot collect twice.
      const r = await db.query(
        'UPDATE bank_direct_debits SET active=NOT active WHERE id=$1 RETURNING *', [b.id]);
      if (!r.rows[0]) return send(res, 404, { error: 'Direct debit not found' });
      return send(res, 200, { ok: true, directDebit: B.directDebitRow(r.rows[0]) });
    }
    if (action === 'get_insights') {
      return send(res, 200, { ok: true, insights: await B.getSpendingInsights(db, b.month) });
    }
    if (action === 'search_transactions') {
      return send(res, 200, { ok: true, ...(await B.searchTransactions(db, b)) });
    }
    if (action === 'statement_csv') {
      return send(res, 200, { ok: true, ...(await B.getStatementCsv(db, b)) });
    }
    if (action === 'set_alert_rule') {
      return send(res, 200, { ok: true, ...(await B.setAlertRule(db, b)) });
    }
    if (action === 'delete_alert_rule') {
      return send(res, 200, { ok: true, ...(await B.deleteAlertRule(db, b.id)) });
    }
    if (action === 'create_dispute') {
      return send(res, 200, { ok: true, ...(await B.createDispute(db, b)) });
    }
    if (action === 'simulate_loan_overpayment') {
      return send(res, 200, { ok: true, ...(await B.simulateLoanOverpaymentFor(db, b)) });
    }
    if (action === 'update_dispute') {
      return send(res, 200, { ok: true, ...(await B.updateDispute(db, b)) });
    }
    if (action === 'seed') {
      const c = await db.query('SELECT COUNT(*)::int AS n FROM bank_accounts');
      if (c.rows[0].n > 0) return send(res, 200, { ok: true, seeded: false });
      const mk = async (name, type, bal) => {
        const number = 'LN' + String(Math.floor(10000000 + Math.random() * 90000000));
        const r = await db.query('INSERT INTO bank_accounts(name,type,account_number,balance,sort_code) VALUES($1,$2,$3,$4,$5) RETURNING *',
          [name, type, number, bal, B.genSortCode()]);
        await db.query(`INSERT INTO bank_transactions(account_id,type,amount,note,balance_after) VALUES($1,'deposit',$2,'Opening balance',$2)`,
          [r.rows[0].id, bal]);
        return r.rows[0];
      };
      const cur = await mk('Everyday Current', 'current', 1250);
      const sav = await mk('Rainy Day Savings', 'savings', 3400);
      await B.transfer(db, cur.id, sav.id, 200, 'Monthly saving', 'Savings', { email: false });
      await B.withdraw(db, cur.id, 45.5, 'Groceries', 'Food', { email: false });
      await B.deposit(db, cur.id, 1800, 'Salary (demo)', 'Income', { email: false });
      return send(res, 200, { ok: true, seeded: true });
    }
    return send(res, 400, { error: 'Unknown action' });
  } catch (e) {
    return send(res, e.user ? 400 : 500, { error: e.user ? e.message : 'Server error' });
  }
};
