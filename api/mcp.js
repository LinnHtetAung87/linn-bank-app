'use strict';
const B = require('./_bank');
// 41 MCP tools (added net-worth trend, goal forecast, loan overpayment sim).
const TOOLS = [
  { name: 'get_summary', description: 'Total balance, accounts count, this-month in/out (demo bank).', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_accounts', description: 'List demo bank accounts with balances.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_transactions', description: 'List transactions, optionally for one account.', inputSchema: { type: 'object', properties: { account_id: { type: 'number' }, limit: { type: 'number' } } } },
  { name: 'get_statement', description: 'Monthly statement summary (in/out) for YYYY-MM, default current month.', inputSchema: { type: 'object', properties: { month: { type: 'string' } } } },
  { name: 'deposit', description: 'Deposit demo money into an account.', inputSchema: { type: 'object', properties: { account_id: { type: 'number' }, amount: { type: 'number' }, note: { type: 'string' } }, required: ['account_id', 'amount'] } },
  { name: 'transfer', description: 'Transfer demo money between own accounts.', inputSchema: { type: 'object', properties: { from_id: { type: 'number' }, to_id: { type: 'number' }, amount: { type: 'number' }, note: { type: 'string' } }, required: ['from_id', 'to_id', 'amount'] } },
  { name: 'get_goals', description: 'List savings goals with progress.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_analytics', description: 'Spending analytics: category outflows this month + last 6 months in/out.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_credit_score', description: 'Demo credit score 0-999 with band, factors and history.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_payees', description: 'List saved payees.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_rewards', description: 'Rewards points balance, cashback value and history.', inputSchema: { type: 'object', properties: { limit: { type: 'number' } } } },
  { name: 'get_notifications', description: 'Recent in-app notifications and unread count.', inputSchema: { type: 'object', properties: { limit: { type: 'number' } } } },
  { name: 'list_direct_debits', description: 'List direct debits with amount, day of month and active status.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_loans', description: 'List loans with outstanding balance, monthly payment and status.', inputSchema: { type: 'object', properties: {} } },
  { name: 'pay_payee', description: 'Pay a saved payee from an account (demo money).', inputSchema: { type: 'object', properties: { payee_id: { type: 'number' }, from_account_id: { type: 'number' }, amount: { type: 'number' }, reference: { type: 'string' } }, required: ['payee_id', 'from_account_id', 'amount'] } },
  { name: 'apply_loan', description: 'Apply for a demo loan; auto decision from credit score and balance.', inputSchema: { type: 'object', properties: { account_id: { type: 'number' }, amount: { type: 'number' }, term_months: { type: 'number' }, purpose: { type: 'string' } }, required: ['account_id', 'amount', 'term_months'] } },
  { name: 'redeem_rewards', description: 'Redeem rewards points for cashback into an account (100 points = £1).', inputSchema: { type: 'object', properties: { account_id: { type: 'number' }, points: { type: 'number' } }, required: ['account_id', 'points'] } },
  { name: 'get_integrations', description: 'Integration status booleans (no keys): Resend email configured or queued; Stripe not applicable (demo bank, no real money). Includes email queue counts.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_budgets', description: 'Category monthly budgets with this-month spend, remaining and over-budget flags (demo).', inputSchema: { type: 'object', properties: {} } },
  { name: 'set_budget', description: 'Set a category monthly budget limit (demo); monthly_limit 0 removes it.', inputSchema: { type: 'object', properties: { category: { type: 'string' }, monthly_limit: { type: 'number' } }, required: ['category', 'monthly_limit'] } },
  { name: 'get_cashflow_forecast', description: 'Forecast known outflows (scheduled payments, direct debits, loan repayments) over the next days (default 30) vs current balance (demo, no real money).', inputSchema: { type: 'object', properties: { days: { type: 'number' } } } },
  { name: 'get_roundups', description: 'Demo round-ups: settings, pending spare-change total from recent spending, history and total saved.', inputSchema: { type: 'object', properties: {} } },
  { name: 'set_roundup', description: 'Turn demo round-ups on/off: enabled, source_account_id, target_account_id, multiplier 1-5.', inputSchema: { type: 'object', properties: { enabled: { type: 'boolean' }, source_account_id: { type: 'number' }, target_account_id: { type: 'number' }, multiplier: { type: 'number' } }, required: ['enabled'] } },
  { name: 'apply_roundups', description: 'Apply pending demo round-ups now: move spare change from source to target account (each spending tx rounded once).', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_subscriptions', description: 'Detect recurring payments/subscriptions from repeated similar demo transactions: avg amount, cadence, monthly cost, next expected.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_safe_to_spend', description: 'Demo safe-to-spend: balance minus 30-day known outflows and goal monthly needed, plus safe-per-day to month end.', inputSchema: { type: 'object', properties: {} } },
  { name: 'list_payment_requests', description: 'List demo split-bill payment requests with per-person amount, paid count and status.', inputSchema: { type: 'object', properties: {} } },
  { name: 'create_payment_request', description: 'Create a demo split bill: title, account_id, total, people (2-50 including you); per-person share computed.', inputSchema: { type: 'object', properties: { title: { type: 'string' }, account_id: { type: 'number' }, total: { type: 'number' }, people: { type: 'number' } }, required: ['title', 'account_id', 'total', 'people'] } },
  { name: 'settle_payment_request', description: 'Record one demo friend paying their split-bill share into the account; settles when all others have paid.', inputSchema: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] } },
  { name: 'get_spending_insights', description: 'Demo spending insights for YYYY-MM (default current): category change vs prev month with spikes, largest spends, possible duplicate charges, weekday totals.', inputSchema: { type: 'object', properties: { month: { type: 'string' } } } },
  { name: 'search_transactions', description: 'Search demo transactions by text (note/counterparty/category/type), account_id, category, type and amount range; returns matches with in/out totals.', inputSchema: { type: 'object', properties: { q: { type: 'string' }, account_id: { type: 'number' }, category: { type: 'string' }, type: { type: 'string' }, min_amount: { type: 'number' }, max_amount: { type: 'number' }, limit: { type: 'number' } } } },
  { name: 'get_statement_csv', description: 'Demo monthly statement as CSV text for YYYY-MM (default current), optional account_id, with in/out totals.', inputSchema: { type: 'object', properties: { month: { type: 'string' }, account_id: { type: 'number' } } } },
  { name: 'get_alert_rules', description: 'List demo low-balance alert rules (threshold, scope, current GBP balance, triggered state). No real alerts sent.', inputSchema: { type: 'object', properties: {} } },
  { name: 'set_alert_rule', description: 'Create a demo low-balance alert rule: threshold GBP, optional account_id (omit = all accounts), enabled default true.', inputSchema: { type: 'object', properties: { threshold: { type: 'number' }, account_id: { type: 'number' }, enabled: { type: 'boolean' } }, required: ['threshold'] } },
  { name: 'delete_alert_rule', description: 'Delete a demo low-balance alert rule by id.', inputSchema: { type: 'object', properties: { id: { type: 'number' } }, required: ['id'] } },
  { name: 'list_disputes', description: 'List demo transaction disputes with status and the disputed transaction details.', inputSchema: { type: 'object', properties: {} } },
  { name: 'create_dispute', description: 'Raise a demo dispute on a transaction (transaction_id, reason); one open dispute per transaction, moves no money.', inputSchema: { type: 'object', properties: { transaction_id: { type: 'number' }, reason: { type: 'string' } }, required: ['transaction_id', 'reason'] } },
  { name: 'update_dispute', description: 'Update a demo dispute status (open/investigating/resolved/rejected) with optional note.', inputSchema: { type: 'object', properties: { id: { type: 'number' }, status: { type: 'string' }, note: { type: 'string' } }, required: ['id', 'status'] } },
  { name: 'get_net_worth_trend', description: 'Demo net-worth trend: month-end GBP balance rebuilt from demo transactions over the last months (2-24, default 6), with net change per month.', inputSchema: { type: 'object', properties: { months: { type: 'number' } } } },
  { name: 'get_goal_forecast', description: 'Demo savings-goal forecast: remaining, months to goal and projected date at monthly_contribution (else the amount needed by each deadline), on-track flag.', inputSchema: { type: 'object', properties: { monthly_contribution: { type: 'number' } } } },
  { name: 'simulate_loan_overpayment', description: 'Demo loan overpayment simulation (no payment made): by loan_id or outstanding/apr/monthly_payment, plus extra_monthly; returns months and interest saved.', inputSchema: { type: 'object', properties: { loan_id: { type: 'number' }, outstanding: { type: 'number' }, apr: { type: 'number' }, monthly_payment: { type: 'number' }, extra_monthly: { type: 'number' } } } },
];
function validId(v) { const n = Math.floor(parseFloat(v)); return Number.isFinite(n) && n > 0 ? n : null; }
function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}
module.exports = async (req, res) => {
  let b = req.body;
  if (!b || typeof b !== 'object') {
    let raw = ''; try { for await (const c of req) raw += c; b = raw ? JSON.parse(raw) : {}; } catch (_) { b = {}; }
  }
  const id = b.id === undefined ? 1 : b.id;
  const rpcErr = (code, message) => send(res, 200, { jsonrpc: '2.0', id, error: { code, message } });
  if (b.method === 'tools/list')
    return send(res, 200, { jsonrpc: '2.0', id, result: { tools: TOOLS } });
  if (b.method !== 'tools/call') return rpcErr(-32601, 'Method not found');
  if (!B.passwordMatches(req.headers['x-admin-password'], process.env.ADMIN_PASSWORD))
    return rpcErr(-32001, 'Unauthorized: x-admin-password required');
  const name = b.params && b.params.name, args = (b.params && b.params.arguments) || {};
  const db = B.getPool();
  try {
    await B.ensure(db);
    let data;
    if (name === 'get_integrations') {
      const emailQueue = await B.emailQueueStats(db);
      data = { ...B.integrationsStatus(), emailQueue,
        emailQueueQueued: emailQueue.queued, emailQueueSent: emailQueue.sent,
        emailQueueTotal: emailQueue.total, toolCount: TOOLS.length };
    }
    else if (name === 'get_summary') data = await B.summary(db);
    else if (name === 'list_accounts') data = { accounts: (await B.summary(db)).accounts };
    else if (name === 'list_transactions') {
      const limit = Math.min(200, Math.max(1, parseInt(args.limit) || 50));
      const r = args.account_id
        ? await db.query('SELECT * FROM bank_transactions WHERE account_id=$1 ORDER BY id DESC LIMIT $2', [args.account_id, limit])
        : await db.query('SELECT * FROM bank_transactions ORDER BY id DESC LIMIT $1', [limit]);
      data = { transactions: r.rows.map(B.txRow) };
    } else if (name === 'get_statement') {
      const month = /^\d{4}-\d{2}$/.test(args.month || '') ? args.month : new Date().toISOString().slice(0, 7);
      const r = await db.query(
        `SELECT COALESCE(SUM(amount) FILTER (WHERE type IN ('deposit','transfer_in','interest','reward','loan')),0) AS inflow,
                COALESCE(SUM(amount) FILTER (WHERE type IN ('withdraw','transfer_out','goal','payee','direct_debit','loan_repayment')),0) AS outflow,
                COUNT(*)::int AS n FROM bank_transactions WHERE to_char(created_at,'YYYY-MM')=$1`, [month]);
      data = { month, in: parseFloat(r.rows[0].inflow), out: parseFloat(r.rows[0].outflow), transactions: r.rows[0].n };
    } else if (name === 'deposit') {
      const amount = B.validAmount(args.amount);
      if (!amount) return rpcErr(-32602, 'amount must be more than 0');
      data = await B.deposit(db, args.account_id, amount, args.note || '');
    } else if (name === 'transfer') {
      const amount = B.validAmount(args.amount);
      if (!amount) return rpcErr(-32602, 'amount must be more than 0');
      data = await B.transfer(db, args.from_id, args.to_id, amount, args.note || '');
    } else if (name === 'get_goals') {
      const r = await db.query('SELECT * FROM bank_goals ORDER BY id');
      data = { goals: r.rows.map(B.goalRow) };
    } else if (name === 'get_analytics') {
      data = await B.analytics(db);
    } else if (name === 'get_credit_score') {
      data = await B.creditScore(db);
    } else if (name === 'list_payees') {
      const r = await db.query('SELECT * FROM bank_payees ORDER BY name, id');
      data = { payees: r.rows.map(B.payeeRow) };
    } else if (name === 'get_rewards') {
      data = await B.getRewards(db, args.limit);
    } else if (name === 'get_notifications') {
      const limit = Math.min(100, Math.max(1, parseInt(args.limit) || 20));
      const r = await db.query('SELECT * FROM bank_notifications ORDER BY id DESC LIMIT $1', [limit]);
      data = { unread: r.rows.filter(n => !n.is_read).length,
        notifications: r.rows.map(n => ({ id: n.id, message: n.message, isRead: n.is_read, createdAt: n.created_at })) };
    } else if (name === 'list_direct_debits') {
      const r = await db.query('SELECT * FROM bank_direct_debits ORDER BY day_of_month, id');
      data = { directDebits: r.rows.map(B.directDebitRow) };
    } else if (name === 'list_loans') {
      const r = await db.query('SELECT * FROM bank_loans ORDER BY id DESC');
      data = { loans: r.rows.map(B.loanRow) };
    } else if (name === 'pay_payee') {
      const payeeId = validId(args.payee_id), fromId = validId(args.from_account_id);
      const amount = B.validAmount(args.amount);
      if (!payeeId) return rpcErr(-32602, 'payee_id must be a positive number');
      if (!fromId) return rpcErr(-32602, 'from_account_id must be a positive number');
      if (!amount) return rpcErr(-32602, 'amount must be more than 0');
      const ref = typeof args.reference === 'string' ? args.reference.slice(0, 200) : '';
      data = await B.payPayee(db, payeeId, fromId, amount, ref);
    } else if (name === 'apply_loan') {
      const accountId = validId(args.account_id);
      const amount = B.validAmount(args.amount);
      const term = Math.floor(parseFloat(args.term_months));
      if (!accountId) return rpcErr(-32602, 'account_id must be a positive number');
      if (!amount) return rpcErr(-32602, 'amount must be more than 0');
      if (!Number.isFinite(term) || term < 1 || term > 60)
        return rpcErr(-32602, 'term_months must be 1–60');
      const purpose = typeof args.purpose === 'string' ? args.purpose.slice(0, 120) : '';
      data = await B.applyLoan(db, accountId, amount, term, purpose);
    } else if (name === 'redeem_rewards') {
      const accountId = validId(args.account_id);
      const points = Math.floor(parseFloat(args.points));
      if (!accountId) return rpcErr(-32602, 'account_id must be a positive number');
      if (!Number.isFinite(points) || points <= 0)
        return rpcErr(-32602, 'points must be more than 0');
      data = await B.redeemRewards(db, accountId, points);
    } else if (name === 'get_budgets') {
      data = await B.getBudgets(db);
    } else if (name === 'set_budget') {
      const category = typeof args.category === 'string' ? args.category : '';
      if (!B.CATEGORIES.includes(category))
        return rpcErr(-32602, 'category must be one of ' + B.CATEGORIES.join(', '));
      const limit = B.num(args.monthly_limit);
      if (!Number.isFinite(limit) || limit < 0)
        return rpcErr(-32602, 'monthly_limit must be 0 or more');
      data = await B.setBudget(db, category, limit);
    } else if (name === 'get_cashflow_forecast') {
      data = await B.cashflowForecast(db, args.days);
    } else if (name === 'get_roundups') {
      data = await B.getRoundups(db);
    } else if (name === 'set_roundup') {
      data = await B.setRoundup(db, { enabled: !!args.enabled,
        sourceAccountId: args.source_account_id, targetAccountId: args.target_account_id,
        multiplier: args.multiplier });
    } else if (name === 'apply_roundups') {
      data = await B.applyRoundups(db);
    } else if (name === 'get_subscriptions') {
      data = await B.getSubscriptions(db);
    } else if (name === 'get_safe_to_spend') {
      data = await B.safeToSpend(db);
    } else if (name === 'list_payment_requests') {
      data = await B.listPaymentRequests(db);
    } else if (name === 'create_payment_request') {
      data = await B.createPaymentRequest(db, { title: args.title,
        accountId: args.account_id, total: args.total, people: args.people });
    } else if (name === 'settle_payment_request') {
      const rid = validId(args.id);
      if (!rid) return rpcErr(-32602, 'id must be a positive number');
      data = await B.settlePaymentRequest(db, rid);
    } else if (name === 'get_spending_insights') {
      data = await B.getSpendingInsights(db, args.month);
    } else if (name === 'search_transactions') {
      data = await B.searchTransactions(db, { q: args.q, accountId: args.account_id,
        category: args.category, type: args.type, minAmount: args.min_amount,
        maxAmount: args.max_amount, limit: args.limit });
    } else if (name === 'get_statement_csv') {
      data = await B.getStatementCsv(db, { month: args.month, accountId: args.account_id });
    } else if (name === 'get_alert_rules') {
      data = await B.getAlertRules(db);
    } else if (name === 'set_alert_rule') {
      data = await B.setAlertRule(db, { threshold: args.threshold,
        accountId: args.account_id, enabled: args.enabled });
    } else if (name === 'delete_alert_rule') {
      const rid = validId(args.id);
      if (!rid) return rpcErr(-32602, 'id must be a positive number');
      data = await B.deleteAlertRule(db, rid);
    } else if (name === 'list_disputes') {
      data = await B.listDisputes(db);
    } else if (name === 'create_dispute') {
      data = await B.createDispute(db, { transactionId: args.transaction_id, reason: args.reason });
    } else if (name === 'update_dispute') {
      data = await B.updateDispute(db, args);
    } else if (name === 'get_net_worth_trend') {
      data = await B.getNetWorthTrend(db, args.months);
    } else if (name === 'get_goal_forecast') {
      data = await B.getGoalForecast(db, args.monthly_contribution);
    } else if (name === 'simulate_loan_overpayment') {
      data = await B.simulateLoanOverpaymentFor(db, { loan_id: args.loan_id,
        outstanding: args.outstanding, apr: args.apr,
        monthlyPayment: args.monthly_payment, extraMonthly: args.extra_monthly });
    } else return rpcErr(-32601, 'Unknown tool: ' + name);
    return send(res, 200, { jsonrpc: '2.0', id,
      result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] } });
  } catch (e) {
    return rpcErr(e.user ? -32602 : -32000, e.user ? e.message : 'Tool failed');
  }
};
