// Flutterwave payment links + webhook. No API secret key is used.
// A payment is trusted only if the webhook carries FLW_WEBHOOK_SECRET_HASH, or an admin confirms it.
const crypto = require('crypto');
const db = require('./db');

const env = k => (process.env[k] || '').trim();
const json = k => { try { return JSON.parse(env(k) || '{}'); } catch { throw Error(`${k} must be valid JSON`); } };
const DAY = 864e5;

module.exports = function payments(app, { auth, admin, fail, currency, domainSales }) {
  const id = () => crypto.randomUUID(), now = () => new Date().toISOString();
  const plans = Object.fromEntries([2, 3].map(n => [`phase${n}`, {
    label: `Angel Phase ${n}`,
    amount: Number(env(`ANGEL_PHASE${n}_PRICE`) || (n === 2 ? 9000 : 14000)),
    planId: env(`FLW_PAYMENT_PLAN_PHASE${n}_ID`),
    link: env(`FLW_PAYMENT_LINK_PHASE${n}`),
  }]));
  const memberships = () => Object.fromEntries(Object.entries(json('ANGEL_MEMBERSHIP_PRODUCTS_JSON')).filter(([, v]) => v && Number(v.amount) > 0));
  // Keys may be written as ".com", "com" or with a label such as ".com NGN 22,000".
  const extension = key => '.' + key.trim().split(/\s+/)[0].replace(/^\./, '').toLowerCase();
  const domainLink = tld => Object.entries(json('FLW_DOMAIN_LINKS_JSON')).find(([k]) => extension(k) === tld)?.[1] || env('FLW_DOMAIN_PAYMENT_LINK');

  // Records what the customer is about to pay for and returns the link to send them to.
  function startCheckout({ user, kind, productId, amount, link, duration }) {
    if (!/^https:\/\//.test(link || '')) throw Object.assign(Error('The payment link for this item is not configured yet. Please contact support.'), { status: 503 });
    // Only the newest unpaid checkout for an amount stays open, so a payment has one possible match.
    db.prepare("UPDATE payment_transactions SET status='superseded' WHERE user_id=? AND amount=? AND status='pending'").run(user.id, amount);
    const ref = 'ANGEL-' + crypto.randomBytes(16).toString('hex');
    db.prepare("INSERT INTO payment_transactions(id,user_id,tx_ref,kind,product_id,amount,currency,status,duration_days) VALUES(?,?,?,?,?,?,?,'pending',?)")
      .run(id(), user.id, ref, kind, productId, amount, currency, duration);
    return { checkout_url: link, tx_ref: ref, amount, currency, email: user.email };
  }

  const setPlan = (userId, plan) => db.prepare('UPDATE users SET plan=?,expires_at=? WHERE id=?').run(plan, new Date(Date.now() + 30 * DAY).toISOString(), userId);

  const activate = db.transaction((p, flwId) => {
    db.prepare("UPDATE payment_transactions SET status='successful',flutterwave_transaction_id=?,paid_at=? WHERE id=?").run(flwId, now(), p.id);
    if (p.kind === 'domain') domainSales.fulfil(p);
    else if (p.kind === 'subscription') setPlan(p.user_id, p.product_id);
    else db.prepare("INSERT INTO memberships(id,user_id,membership_type,status,expires_at,payment_id) VALUES(?,?,?,'active',?,?)")
      .run(id(), p.user_id, p.product_id, new Date(Date.now() + (p.duration_days || 365) * DAY).toISOString(), p.id);
  });

  function handleCharge(tx) {
    const flwId = String(tx.id), email = String(tx.customer?.email || '').toLowerCase(), amount = Number(tx.amount);
    if (db.prepare('SELECT 1 FROM payment_transactions WHERE flutterwave_transaction_id=?').get(flwId)) return 'duplicate';
    const planId = String(tx.payment_plan || tx.paymentPlan || '');
    const planKey = Object.keys(plans).find(k => planId && plans[k].planId === planId);
    const user = db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(email);
    if (user && tx.currency === currency) {
      const pending = db.prepare("SELECT * FROM payment_transactions WHERE user_id=? AND amount=? AND currency=? AND status='pending' ORDER BY rowid DESC")
        .all(user.id, amount, currency).find(p => !planKey || p.product_id === planKey);
      if (pending) { activate(pending, flwId); return 'activated'; }
      // Monthly renewal (no checkout started here).
      const key = planKey || (plans[user.plan]?.amount === amount ? user.plan : null);
      if (key && amount >= plans[key].amount) {
        db.prepare("INSERT INTO payment_transactions(id,user_id,tx_ref,kind,product_id,amount,currency,status,duration_days,flutterwave_transaction_id,paid_at) VALUES(?,?,?,'subscription',?,?,?,'successful',30,?,?)")
          .run(id(), user.id, 'renewal-' + flwId, key, Math.round(amount), currency, flwId, now());
        setPlan(user.id, key);
        return 'renewed';
      }
    }
    db.prepare('INSERT OR IGNORE INTO unmatched_payments(flutterwave_transaction_id,email,amount,currency) VALUES(?,?,?,?)').run(flwId, email, amount, String(tx.currency || ''));
    return 'unmatched';
  }

  app.get('/api/payments/catalog', (q, s) => {
    try {
      s.json({ currency,
        subscriptions: Object.entries(plans).map(([k, v]) => ({ id: k, name: v.label, amount: v.amount, interval: 'monthly' })),
        memberships: Object.entries(memberships()).map(([k, v]) => ({ id: k, name: v.name || k, amount: Number(v.amount), duration_days: Number(v.duration_days || 365) })) });
    } catch (e) { fail(s, 500, e.message); }
  });
  app.post('/api/payments/checkout', auth, (q, s) => {
    try {
      const { kind, product_id } = q.body || {};
      if (q.user.role === 'admin') return fail(s, 400, 'Administrator accounts already have unlimited access. No payment is needed.');
      let item;
      if (kind === 'subscription') item = plans[product_id] && { ...plans[product_id], duration: 30 };
      else if (kind === 'membership') { const m = memberships()[product_id]; item = m && { amount: Number(m.amount), link: m.link, duration: Number(m.duration_days || 365) }; }
      else return fail(s, 422, 'Invalid payment kind');
      if (!item || !Object.hasOwn(kind === 'subscription' ? plans : memberships(), product_id)) return fail(s, 404, 'Product not found');
      s.json(startCheckout({ user: q.user, kind, productId: product_id, amount: item.amount, link: item.link, duration: item.duration }));
    } catch (e) { fail(s, e.status || 500, e.message); }
  });
  app.post('/api/payments/webhook', (q, s) => {
    const expected = Buffer.from(env('FLW_WEBHOOK_SECRET_HASH')), supplied = Buffer.from(String(q.headers['verif-hash'] || ''));
    if (!expected.length || expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) return fail(s, 401, 'Invalid Flutterwave webhook signature');
    const tx = q.body.data || q.body; // Flutterwave sends either shape
    let result = 'ignored';
    if (tx.id && tx.status === 'successful') result = handleCharge(tx);
    s.json({ received: true, result });
  });
  app.get('/api/payments/history', auth, (q, s) => s.json(db.prepare("SELECT tx_ref,kind,product_id,amount,currency,status,created_at,paid_at FROM payment_transactions WHERE user_id=? AND status!='superseded' ORDER BY created_at DESC LIMIT 50").all(q.user.id)));
  app.get('/api/payments/memberships', auth, (q, s) => s.json(db.prepare('SELECT id,membership_type type,status,expires_at FROM memberships WHERE user_id=? ORDER BY created_at DESC').all(q.user.id)));
  app.get('/api/admin/payments', auth, admin, (q, s) => s.json({
    pending: db.prepare("SELECT p.id,p.kind,p.product_id,p.amount,p.currency,p.status,p.created_at,u.email FROM payment_transactions p JOIN users u ON u.id=p.user_id WHERE p.status IN ('pending','superseded') ORDER BY p.created_at DESC LIMIT 200").all(),
    unmatched: db.prepare('SELECT * FROM unmatched_payments ORDER BY created_at DESC LIMIT 200').all() }));
  // Use only after seeing the money in the Flutterwave dashboard.
  app.post('/api/admin/payments/:id/confirm', auth, admin, (q, s) => {
    const p = db.prepare("SELECT * FROM payment_transactions WHERE id=? AND status IN ('pending','superseded')").get(q.params.id);
    if (!p) return fail(s, 404, 'No unpaid checkout with that ID');
    activate(p, null);
    s.json({ status: 'successful' });
  });
  return { startCheckout, domainLink };
};
